import { preferenceUpdate } from '@nubbist/contracts'
import { credentialFieldBytes, passwordChange } from '@nubbist/contracts/admin'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { registerTestPages } from './access.ts'
import { registerAdmin } from './admin.ts'
import { isOwner } from './administration.ts'
import { registerRuntimeDocuments, type TestRuntime } from './admission.ts'
import { hashPassword, storeCredential, verifyPassword } from './credentials.ts'
import { type Home, lifetimeSeconds, login, resolveUser, revokeSession } from './sessions.ts'

const failure = { error: 'authentication_failed' }

function loopback(request: FastifyRequest) {
  return (
    ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.ip) &&
    /^(127\.0\.0\.1|localhost|\[::1\])(:[0-9]+)?$/.test(request.headers.host ?? '')
  )
}

export async function registerSessionApi(
  app: FastifyInstance,
  {
    db,
    loopbackHttp,
    instanceDirectory,
    snapshotMaxBytes,
    testRuntime,
  }: {
    db: Home
    loopbackHttp: boolean
    instanceDirectory?: string
    snapshotMaxBytes: number
    testRuntime?: TestRuntime
  },
) {
  const name = loopbackHttp ? 'nubbist_dev' : '__Host-nubbist'
  const attributes = `Path=/; HttpOnly; SameSite=Strict${loopbackHttp ? '' : '; Secure'}`
  const cookie = (value: string, age: number) => `${name}=${value}; Max-Age=${age}; ${attributes}`
  const pattern = new RegExp(`(?:^|;\\s*)${name}=([A-Za-z0-9_-]{43})(?:;|$)`)
  const readToken = (request: FastifyRequest) => pattern.exec(request.headers.cookie ?? '')?.[1]

  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store')
    const { host, origin } = request.headers
    const expected = `${loopbackHttp ? 'http' : 'https'}://${host}`
    if (
      !host ||
      (loopbackHttp && !loopback(request)) ||
      ((!['GET', 'HEAD'].includes(request.method) || origin !== undefined) && origin !== expected)
    ) {
      return reply.code(403).send({ error: 'forbidden' })
    }
  })
  // JSON parser diagnostics can include fragments of the request body.
  app.setErrorHandler((error, _, reply) => {
    const status = (error as { statusCode?: number }).statusCode
    reply.code(status && status >= 400 && status < 500 ? status : 500).send(failure)
  })

  const testDocument = testRuntime?.pages && registerTestPages(testRuntime.pages)
  app.register(registerAdmin, {
    prefix: '/admin',
    testDocument,
    db,
    readToken,
    instanceDirectory,
    snapshotMaxBytes,
  })
  registerRuntimeDocuments(
    app,
    db,
    readToken,
    instanceDirectory,
    testDocument,
    testRuntime?.courseGrant,
  )

  function profile(user: NonNullable<ReturnType<typeof resolveUser>>) {
    return { ...user, isOwner: isOwner(db, String(user.id)) }
  }

  const attempts = new Map<string, number>()
  let reset = Date.now() + 60_000
  let pending = 0
  const bodyLimit = 2 * credentialFieldBytes + 1024
  function limited(key: string, reply: FastifyReply) {
    const now = Date.now()
    if (now >= reset) {
      attempts.clear()
      reset = now + 60_000
    }
    const count = attempts.get(key) ?? 0
    if (count >= 5 || pending >= 2) {
      reply
        .code(429)
        .header('Retry-After', Math.ceil((reset - now) / 1000))
        .send(failure)
      return true
    }
    attempts.set(key, count + 1)
    return false
  }

  app.post<{ Body: { username?: unknown; password?: unknown } }>(
    '/auth/login',
    { bodyLimit },
    async (request, reply) => {
      if (limited(`login:${request.ip}`, reply)) return reply
      const { username, password } = request.body ?? {}
      if (typeof username !== 'string' || typeof password !== 'string' || !password) {
        return reply.code(401).send(failure)
      }
      pending++
      try {
        const session = await login(db, username.trim(), password, readToken(request))
        if (!session?.user) return reply.code(401).send(failure)
        reply.header('Set-Cookie', cookie(session.token, lifetimeSeconds))
        return profile(session.user)
      } finally {
        pending--
      }
    },
  )

  app.post('/auth/password', { bodyLimit }, async (request, reply) => {
    const token = readToken(request)
    const user = token && resolveUser(db, token)
    if (!token || !user) return reply.code(401).send(failure)
    const id = String(user.id)
    const expected = request.headers['x-nubbist-user']
    if (expected !== undefined && expected !== encodeURIComponent(id))
      return reply.code(409).send({ error: 'account_changed' })

    const input = passwordChange.safeParse(request.body)
    if (!input.success) return reply.code(400).send({ error: 'invalid_request' })
    if (limited(`password:${id}`, reply)) return reply
    pending++
    try {
      const { currentPassword, newPassword } = input.data
      if (!(await verifyPassword(db, id, currentPassword))) {
        return reply.code(400).send({ error: 'incorrect_password' })
      }
      const credential = await hashPassword(newPassword)
      let changed = false
      db.transaction(() => {
        // A reset or another change during scrypt also revokes this token.
        if (resolveUser(db, token)?.id !== id) return
        storeCredential(db, id, credential)
        changed = true
      })
      if (!changed) return reply.code(401).send(failure)
      return reply.header('Set-Cookie', cookie('', 0)).code(204).send()
    } finally {
      pending--
    }
  })

  app.get('/auth/defaults', async () =>
    db.get('SELECT language, locale FROM instance_settings WHERE id = 1'),
  )

  app.post('/auth/preferences', async (request, reply) => {
    const token = readToken(request)
    if (!token) return reply.code(401).send(failure)
    const change = preferenceUpdate.safeParse(request.body)
    if (!change.success) return reply.code(400).send({ error: 'invalid_preferences' })

    // The cookie can change in another tab. The header only checks for a stale view.
    const expected = request.headers['x-nubbist-user']
    let user: ReturnType<typeof resolveUser>
    let mismatch = false
    db.transaction(() => {
      user = resolveUser(db, token)
      if (!user) return
      if (expected !== undefined && expected !== encodeURIComponent(String(user.id))) {
        mismatch = true
        return
      }
      user = { ...user, ...change.data }
      db.run(
        'UPDATE users SET language = ?, locale = ? WHERE id = ?',
        user.language,
        user.locale,
        user.id,
      )
    })
    if (mismatch) return reply.code(409).send({ error: 'account_changed' })
    return user ? profile(user) : reply.code(401).send(failure)
  })

  app.get('/auth/me', async (request, reply) => {
    const token = readToken(request)
    const user = token && resolveUser(db, token)
    return user ? profile(user) : reply.code(401).send(failure)
  })

  app.post('/auth/logout', async (request, reply) => {
    const token = readToken(request)
    if (token) revokeSession(db, token)
    return reply.header('Set-Cookie', cookie('', 0)).code(204).send()
  })
}
