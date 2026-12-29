import type { FastifyInstance, FastifyRequest } from 'fastify'
import { type Home, lifetimeSeconds, login, resolveUser, revokeSession } from './sessions.ts'

const failure = { error: 'authentication_failed' }

function loopback(request: FastifyRequest) {
  return (
    ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.ip) &&
    /^(127\.0\.0\.1|localhost|\[::1\])(:[0-9]+)?$/.test(request.headers.host ?? '')
  )
}

export async function registerAuth(
  app: FastifyInstance,
  { db, loopbackHttp }: { db: Home; loopbackHttp: boolean },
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
      ((request.method === 'POST' || origin !== undefined) && origin !== expected)
    ) {
      return reply.code(403).send({ error: 'forbidden' })
    }
  })
  // JSON parser diagnostics can include fragments of the request body.
  app.setErrorHandler((error, _, reply) => {
    const status = (error as { statusCode?: number }).statusCode
    reply.code(status && status >= 400 && status < 500 ? status : 500).send(failure)
  })

  const attempts = new Map<string, number>()
  let reset = Date.now() + 60_000
  let pending = 0
  app.post<{ Body: { username?: unknown; password?: unknown } }>(
    '/login',
    { bodyLimit: 16 * 1024 },
    async (request, reply) => {
      const now = Date.now()
      if (now >= reset) {
        attempts.clear()
        reset = now + 60_000
      }
      const count = attempts.get(request.ip) ?? 0
      if (count >= 5 || pending >= 2) {
        return reply
          .code(429)
          .header('Retry-After', Math.ceil((reset - now) / 1000))
          .send(failure)
      }
      attempts.set(request.ip, count + 1)
      const { username, password } = request.body ?? {}
      if (typeof username !== 'string' || typeof password !== 'string' || !password) {
        return reply.code(401).send(failure)
      }
      pending++
      try {
        const session = await login(db, username.trim(), password, readToken(request))
        if (!session) return reply.code(401).send(failure)
        reply.header('Set-Cookie', cookie(session.token, lifetimeSeconds))
        return session.user
      } finally {
        pending--
      }
    },
  )

  app.get('/me', async (request, reply) => {
    const token = readToken(request)
    const user = token && resolveUser(db, token)
    return user || reply.code(401).send(failure)
  })

  app.post('/logout', async (request, reply) => {
    const token = readToken(request)
    if (token) revokeSession(db, token)
    return reply.header('Set-Cookie', cookie('', 0)).code(204).send()
  })
}
