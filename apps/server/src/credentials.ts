import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import type { openHome } from './home.ts'

type Home = ReturnType<typeof openHome>

const profile = { algorithm: 'scrypt', version: 1, N: 2 ** 17, r: 8, p: 1 }
const saltBytes = 16
const keyBytes = 32

function derive(password: string, salt: Uint8Array) {
  const { N, r, p } = profile
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, keyBytes, { N, r, p, maxmem: 160 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error)
      else resolve(key)
    })
  })
}

export async function verifyPassword(db: Home, userId: string, password: string) {
  const row = db.get('SELECT * FROM local_credentials WHERE user_id = ?', userId)
  // Only derive with a known profile. Never use arbitrary work factors from storage.
  if (
    !row ||
    row.algorithm !== profile.algorithm ||
    row.version !== BigInt(profile.version) ||
    row.n !== BigInt(profile.N) ||
    row.r !== BigInt(profile.r) ||
    row.p !== BigInt(profile.p) ||
    !(row.salt instanceof Uint8Array) ||
    row.salt.length !== saltBytes ||
    !(row.derived_key instanceof Uint8Array) ||
    row.derived_key.length !== keyBytes
  ) {
    // Unknown accounts still incur the same scrypt work as an incorrect password.
    await derive(password, Buffer.alloc(saltBytes))
    return false
  }
  return timingSafeEqual(await derive(password, row.salt), row.derived_key)
}

export function hasOwner(db: Home) {
  return !!db.get("SELECT 1 FROM memberships WHERE group_id = 'owner' LIMIT 1")
}

export async function createFirstOwner(db: Home, username: string, password: string) {
  const name = username.trim()
  if (!name || !password) throw new Error('Username and password are required')
  if (hasOwner(db)) throw new Error('Owner already configured')

  const id = randomUUID()
  const salt = randomBytes(saltBytes)
  const key = await derive(password, salt)
  db.transaction(() => {
    // The first statement takes SQLite's writer lock before checking membership.
    const result = db.run(
      `INSERT INTO users (id, username)
       SELECT ?, ? WHERE NOT EXISTS (SELECT 1 FROM memberships WHERE group_id = 'owner')`,
      id,
      name,
    )
    if (!result.changes) throw new Error('Owner already configured')
    db.run(
      `INSERT INTO local_credentials (user_id, algorithm, version, n, r, p, salt, derived_key)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      profile.algorithm,
      profile.version,
      profile.N,
      profile.r,
      profile.p,
      salt,
      key,
    )
    db.run("INSERT INTO memberships (group_id, user_id) VALUES ('owner', ?)", id)
  })
  return id
}
