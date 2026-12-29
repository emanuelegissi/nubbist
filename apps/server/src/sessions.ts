import { createHash, randomBytes } from 'node:crypto'
import { verifyPassword } from './credentials.ts'
import type { openHome } from './home.ts'

export type Home = ReturnType<typeof openHome>
export const lifetimeSeconds = 8 * 60 * 60

function digest(token: string) {
  return createHash('sha256').update(token).digest()
}

export async function login(db: Home, username: string, password: string, previous?: string) {
  const account = db.get(
    `SELECT id, derived_key FROM users JOIN local_credentials ON user_id = id
     WHERE username = ? AND active = 1`,
    username,
  )
  const id = account?.id
  const valid = await verifyPassword(db, typeof id === 'string' ? id : '', password)
  if (!valid || typeof id !== 'string' || !account) return

  const token = randomBytes(32).toString('base64url')
  const now = Date.now()
  let issued = false
  db.transaction(() => {
    // Recheck the account and credential after asynchronous password verification.
    const result = db.run(
      `INSERT INTO sessions (token_digest, user_id, expires_at)
       SELECT ?, id, ? FROM users JOIN local_credentials ON user_id = id
       WHERE id = ? AND username = ? AND active = 1 AND derived_key = ?`,
      digest(token),
      now + lifetimeSeconds * 1000,
      id,
      username,
      account.derived_key,
    )
    if (!result.changes) return
    issued = true
    if (previous) revokeSession(db, previous)
    db.run('DELETE FROM sessions WHERE expires_at <= ?', now)
  })
  if (issued) return { token, user: resolveUser(db, token) }
}

export function resolveUser(db: Home, token: string) {
  return db.get(
    `SELECT id, username, language, locale FROM sessions JOIN users ON user_id = id
     WHERE token_digest = ? AND expires_at > ? AND active = 1`,
    digest(token),
    Date.now(),
  )
}

export function revokeSession(db: Home, token: string) {
  db.run('DELETE FROM sessions WHERE token_digest = ?', digest(token))
}
