import { createHash, randomBytes } from 'node:crypto'
import type { Home } from '../src/sessions.js'

export function session(db: Home, user: string) {
  const token = randomBytes(32).toString('base64url')
  db.run(
    'INSERT INTO sessions VALUES (?, ?, ?)',
    createHash('sha256').update(token).digest(),
    user,
    Date.now() + 60000,
  )
  return token
}

export function seed(db: Home) {
  db.exec(`
    INSERT INTO users (id, username) VALUES ('a','alice'), ('b','bob');
    INSERT INTO memberships VALUES ('owner','a');
  `)
  return session(db, 'a')
}
