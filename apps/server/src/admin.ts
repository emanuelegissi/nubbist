import { randomUUID } from 'node:crypto'
import { groupName, newUser, passwordReset, userChange } from '@nubbist/contracts/admin'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { hashPassword, storeCredential } from './credentials.ts'
import { type Home, resolveUser } from './sessions.ts'

type Options = { db: Home; readToken: (request: FastifyRequest) => string | undefined }
type Target = { Params: { id: string } }
type Membership = { Params: { id: string; memberId: string } }

class AdminError extends Error {
  readonly status: number
  constructor(status: number, code: string) {
    super(code)
    this.status = status
  }
}

// Translate only known home constraints. Never expose SQL, parser errors or request bodies.
const conflicts = new Map([
  ['UNIQUE constraint failed: users.username', 'username_taken'],
  ['UNIQUE constraint failed: groups.name', 'group_name_taken'],
  ['Cannot remove the last active owner', 'last_active_owner'],
  ['Cannot deactivate the last active owner', 'last_active_owner'],
])

export function isOwner(db: Home, id: string) {
  return !!db.get('SELECT 1 FROM active_owners WHERE user_id = ?', id)
}

export function administration(db: Home, token: string | undefined, expected?: string | string[]) {
  function owner() {
    const user = token && resolveUser(db, token)
    if (!user) throw new AdminError(401, 'authentication_failed')
    if (!isOwner(db, String(user.id))) {
      throw new AdminError(403, 'owner_required')
    }
    if (expected !== undefined && expected !== encodeURIComponent(String(user.id))) {
      throw new AdminError(409, 'account_changed')
    }
    return String(user.id)
  }

  function write(
    action: string,
    target: string,
    change: (actor: string, now: number) => false | undefined,
    member?: string,
  ) {
    db.transaction(() => {
      // Password derivation can take time. Recheck the live session and membership at commit.
      const actor = owner()
      const now = Date.now()
      if (change(actor, now) === false) return
      db.run(
        `INSERT INTO admin_audit (actor_id, action, target_id, member_id, created_at)
         VALUES (?, ?, ?, ?, ?)`,
        actor,
        action,
        target,
        member ?? null,
        now,
      )
    })
  }

  return { owner, write }
}

export async function registerAdmin(app: FastifyInstance, { db, readToken }: Options) {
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
