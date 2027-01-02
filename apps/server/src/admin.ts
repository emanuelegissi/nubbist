import { randomUUID } from 'node:crypto'
import { groupName, newUser, passwordReset, userChange } from '@nubbist/contracts/admin'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { AdminError, administration } from './administration.ts'
import { registerDocumentAdmin, type TestDocument } from './admission.ts'
import { hashPassword, storeCredential } from './credentials.ts'
import { importDocument } from './import.ts'
import type { Home } from './sessions.ts'

type Options = {
  testDocument?: TestDocument
  instanceDirectory?: string
  snapshotMaxBytes: number
  db: Home
  readToken: (request: FastifyRequest) => string | undefined
}
type Target = { Params: { id: string } }
type Membership = { Params: { id: string; memberId: string } }

// Translate only known home constraints. Never expose SQL, parser errors or request bodies.
const conflicts = new Map([
  ['UNIQUE constraint failed: users.username', 'username_taken'],
  ['UNIQUE constraint failed: groups.name', 'group_name_taken'],
  ['Cannot remove the last active owner', 'last_active_owner'],
  ['Cannot deactivate the last active owner', 'last_active_owner'],
])

export async function registerAdmin(
  app: FastifyInstance,
  { db, readToken, instanceDirectory, snapshotMaxBytes, testDocument }: Options,
) {
  app.setErrorHandler((error, _, reply) => {
    if (error instanceof AdminError) return reply.code(error.status).send({ error: error.message })
    const conflict = error instanceof Error && conflicts.get(error.message)
    if (conflict) return reply.code(409).send({ error: conflict })
    const status = (error as { statusCode?: number }).statusCode
    if (status && status >= 400 && status < 500)
      return reply.code(status).send({ error: 'invalid_request' })
    return reply.code(500).send({ error: 'admin_failed' })
  })

  function admin(request: FastifyRequest) {
    return administration(db, readToken(request), request.headers['x-nubbist-user'])
  }

  app.addHook('preHandler', async (request) => {
    admin(request).owner()
  })

  registerDocumentAdmin(app, db, readToken, instanceDirectory, testDocument)

  if (instanceDirectory) {
    // Keep binary parsing and the larger body limit local to the upload route.
    app.register(async (upload) => {
      const mediaType = 'application/octet-stream'
      upload.addContentTypeParser(mediaType, { parseAs: 'buffer' }, (_, body, done) =>
        done(null, body),
      )
      upload.post<{ Body: Buffer }>(
        '/documents',
        {
          bodyLimit: snapshotMaxBytes,
          async onRequest(request) {
            // The shared preHandler repeats this check after the body arrives.
            admin(request).owner()
            if (
              request.headers['content-type']?.toLowerCase() !== mediaType ||
              request.headers['content-encoding'] !== undefined
            )
              throw new AdminError(415, 'unsupported_media_type')
          },
          errorHandler(error, _, reply) {
            if (error instanceof Error && 'statusCode' in error && error.statusCode === 413)
              return reply.code(413).send({ error: 'snapshot_too_large' })
            throw error
          },
        },
        async (request, reply) => {
          const encoded = request.headers['x-nubbist-document-name']
          if (typeof encoded !== 'string' || encoded.includes(','))
            throw new AdminError(400, 'invalid_document_name')
          let name: string
          try {
            name = decodeURIComponent(encoded)
          } catch {
            throw new AdminError(400, 'invalid_document_name')
          }
          const token = readToken(request)
          if (!token) throw new AdminError(401, 'authentication_failed')
          const result = importDocument(db, token, name, request.body, {
            instanceDirectory,
            maxBytes: snapshotMaxBytes,
          })
          const cleanup = result.cleanupPending ? { cleanupPending: true } : {}
          if (result.ok) return reply.code(201).send({ id: result.id, ...cleanup })
          return reply.code(importStatus(result.code)).send({ error: result.code, ...cleanup })
        },
      )
    })
  }

  function requireUser(id: string) {
    const user = db.get('SELECT username, active FROM users WHERE id = ?', id)
    if (!user) throw new AdminError(404, 'user_not_found')
    return user
  }

  function requireGroup(id: string) {
    const group = db.get('SELECT name FROM groups WHERE id = ?', id)
    if (!group) throw new AdminError(404, 'group_not_found')
    return group
  }

  app.get('/users', async () =>
    db
      .all('SELECT id, username, active FROM users ORDER BY username')
      .map((row) => ({ ...row, active: row.active === 1n })),
  )

  app.post('/users', { bodyLimit: 16 * 1024 }, async (request, reply) => {
    const input = newUser.safeParse(request.body)
    if (!input.success) throw new AdminError(400, 'invalid_request')
    const { username, password } = input.data
    const id = randomUUID()
    const credential = await hashPassword(password)
    admin(request).write('user.create', id, () => {
      db.run('INSERT INTO users (id, username) VALUES (?, ?)', id, username)
      storeCredential(db, id, credential)
    })
    return reply.code(201).send({ id, username, active: true })
  })

  app.patch<Target>('/users/:id', async (request, reply) => {
    const { id } = request.params
    const input = userChange.safeParse(request.body)
    if (!input.success) throw new AdminError(400, 'invalid_request')
    const change = input.data
    if ('username' in change) {
      admin(request).write('user.rename', id, () => {
        if (requireUser(id).username === change.username) return false
        db.run('UPDATE users SET username = ? WHERE id = ?', change.username, id)
      })
    } else {
      admin(request).write(change.active ? 'user.activate' : 'user.deactivate', id, () => {
        if ((requireUser(id).active === 1n) === change.active) return false
        db.run('UPDATE users SET active = ? WHERE id = ?', Number(change.active), id)
      })
    }
    return reply.code(204).send()
  })

  app.post<Target>('/users/:id/password', { bodyLimit: 16 * 1024 }, async (request, reply) => {
    const { id } = request.params
    const input = passwordReset.safeParse(request.body)
    if (!input.success) throw new AdminError(400, 'invalid_request')
    const credential = await hashPassword(input.data.password)
    admin(request).write('user.reset_password', id, () => {
      requireUser(id)
      storeCredential(db, id, credential)
    })
    return reply.code(204).send()
  })

  app.delete<Target>('/users/:id/sessions', async (request, reply) => {
    const { id } = request.params
    admin(request).write('user.revoke_sessions', id, () => {
      requireUser(id)
      if (!db.run('DELETE FROM sessions WHERE user_id = ?', id).changes) return false
    })
    return reply.code(204).send()
  })

  app.get('/groups', async () => ({
    groups: db.all('SELECT id, name FROM groups ORDER BY name'),
    memberships: db.all(
      'SELECT group_id AS groupId, user_id AS userId FROM memberships ORDER BY group_id, user_id',
    ),
  }))

  app.post('/groups', async (request, reply) => {
    const input = groupName.safeParse(request.body)
    if (!input.success) throw new AdminError(400, 'invalid_request')
    const id = randomUUID()
    const { name } = input.data
    admin(request).write('group.create', id, () => {
      db.run('INSERT INTO groups (id, name) VALUES (?, ?)', id, name)
    })
    return reply.code(201).send({ id, name })
  })

  app.patch<Target>('/groups/:id', async (request, reply) => {
    const { id } = request.params
    const input = groupName.safeParse(request.body)
    if (!input.success) throw new AdminError(400, 'invalid_request')
    admin(request).write('group.rename', id, () => {
      if (id === 'owner') throw new AdminError(409, 'protected_group')
      if (requireGroup(id).name === input.data.name) return false
      db.run('UPDATE groups SET name = ? WHERE id = ?', input.data.name, id)
    })
    return reply.code(204).send()
  })

  app.delete<Target>('/groups/:id', async (request, reply) => {
    const { id } = request.params
    admin(request).write('group.delete', id, () => {
      if (id === 'owner') throw new AdminError(409, 'protected_group')
      requireGroup(id)
      if (db.get('SELECT 1 FROM memberships WHERE group_id = ?', id))
        throw new AdminError(409, 'group_not_empty')
      if (db.get('SELECT 1 FROM document_grants WHERE group_id = ?', id))
        throw new AdminError(409, 'group_has_grants')
      db.run('DELETE FROM groups WHERE id = ?', id)
    })
    return reply.code(204).send()
  })

  app.route<Membership>({
    method: ['PUT', 'DELETE'],
    url: '/groups/:id/members/:memberId',
    async handler(request, reply) {
      const { id, memberId } = request.params
      const add = request.method === 'PUT'
      admin(request).write(
        add ? 'membership.add' : 'membership.remove',
        id,
        () => {
          requireGroup(id)
          requireUser(memberId)
          const sql = add
            ? 'INSERT INTO memberships (group_id, user_id) VALUES (?, ?) ON CONFLICT DO NOTHING'
            : 'DELETE FROM memberships WHERE group_id = ? AND user_id = ?'
          if (!db.run(sql, id, memberId).changes) return false
        },
        memberId,
      )
      return reply.code(204).send()
    },
  })
}

function importStatus(code: string) {
  switch (code) {
    case 'authentication_failed':
      return 401
    case 'owner_required':
      return 403
    case 'snapshot_too_large':
      return 413
    case 'document_exists':
      return 409
    case 'invalid_document_name':
    case 'snapshot_empty':
    case 'snapshot_invalid':
    case 'snapshot_integrity_failed':
    case 'snapshot_foreign_key_failed':
    case 'reserved_name':
    case 'incompatible_schema':
      return 400
    default:
      return 500
  }
}
