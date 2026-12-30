import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test } from 'vitest'
import { createFirstOwner, verifyPassword } from '../src/credentials.js'
import { openHome } from '../src/home.js'

function temporaryHome() {
  const directory = mkdtempSync(join(tmpdir(), 'nubbist-'))
  onTestFinished(() => rmSync(directory, { recursive: true }))
  return join(directory, 'home.sqlite')
}

const secret = ' synthetic passphrase àè 🔐 '

test('the first owner and local credential survive reopening and block repeated setup', async () => {
  const path = temporaryHome()
  const db = openHome(path)
  let id: string
  try {
    id = await createFirstOwner(db, ' alice ', secret)
  } finally {
    db.close()
  }

  const reopened = openHome(path)
  onTestFinished(() => reopened.close())
  expect(reopened.all('SELECT id, username FROM users')).toEqual([{ id, username: 'alice' }])
  expect(reopened.all('SELECT * FROM active_owners')).toEqual([{ user_id: id }])
  expect(reopened.get('SELECT * FROM local_credentials')).toMatchObject({
    user_id: id,
    algorithm: 'scrypt',
    version: 1n,
    n: 131072n,
    r: 8n,
    p: 1n,
  })
  await expect(createFirstOwner(reopened, 'bob', secret)).rejects.toThrow(/already configured/)
  await expect(verifyPassword(reopened, id, secret)).resolves.toBe(true)
  await expect(verifyPassword(reopened, id, secret.trim())).resolves.toBe(false)
  await expect(verifyPassword(reopened, 'missing', secret)).resolves.toBe(false)
  reopened.exec('UPDATE local_credentials SET n = 1')
  await expect(verifyPassword(reopened, id, secret)).resolves.toBe(false)
})

test('two connections racing to set up an owner produce one complete account', async () => {
  const path = temporaryHome()
  const first = openHome(path)
  const second = openHome(path)
  onTestFinished(() => {
    first.close()
    second.close()
  })
  const results = await Promise.allSettled([
    createFirstOwner(first, 'alice', secret),
    createFirstOwner(second, 'bob', secret),
  ])
  expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected'])
  expect(first.all('SELECT id FROM users')).toHaveLength(1)
  expect(
    first.all('SELECT user_id FROM local_credentials JOIN active_owners USING (user_id)'),
  ).toHaveLength(1)
})

test('identical passwords produce distinct salts and keys', async () => {
  async function credential() {
    const db = openHome(':memory:')
    try {
      await createFirstOwner(db, 'alice', secret)
      return db.get('SELECT salt, derived_key FROM local_credentials')
    } finally {
      db.close()
    }
  }
  const first = await credential()
  const second = await credential()
  expect(first?.salt).toHaveLength(16)
  expect(first?.derived_key).toHaveLength(32)
  expect(first?.salt).not.toEqual(second?.salt)
  expect(first?.derived_key).not.toEqual(second?.derived_key)
})

test('failure at membership insertion rolls back the user and credential', async () => {
  const db = openHome(':memory:')
  onTestFinished(() => db.close())
  db.exec(`CREATE TRIGGER fail_setup BEFORE INSERT ON memberships
    BEGIN SELECT RAISE(ABORT, 'membership failure'); END`)
  await expect(createFirstOwner(db, 'alice', secret)).rejects.toThrow('membership failure')
  for (const table of ['users', 'local_credentials', 'memberships']) {
    expect(db.all(`SELECT * FROM ${table}`)).toEqual([])
  }
})

test('blank usernames and empty passwords are rejected', async () => {
  const db = openHome(':memory:')
  onTestFinished(() => db.close())
  await expect(createFirstOwner(db, '  ', secret)).rejects.toThrow(/required/)
  await expect(createFirstOwner(db, 'alice', '')).rejects.toThrow(/required/)
  expect(db.all('SELECT * FROM users')).toEqual([])
})

test('setup rejects credentials that cannot be represented on the login screen', async () => {
  const db = openHome(':memory:')
  onTestFinished(() => db.close())
  await expect(createFirstOwner(db, 'ali\0ce', secret)).rejects.toThrow(/required/)
  await expect(createFirstOwner(db, 'alice', 'a'.repeat(16400))).rejects.toThrow(/required/)
  expect(db.all('SELECT * FROM users')).toEqual([])
})
