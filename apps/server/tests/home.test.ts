import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test } from 'vitest'
import { migrateHome, migrations, openHome } from '../src/home.js'
import { openDatabase } from '../src/sqlite.js'

function temporaryHome() {
  const directory = mkdtempSync(join(tmpdir(), 'nubbist-'))
  onTestFinished(() => rmSync(directory, { recursive: true }))
  return join(directory, 'home.sqlite')
}

test('a clean home has defaults and an empty owner group', () => {
  const db = openHome(':memory:')
  onTestFinished(() => db.close())
  expect(db.get('PRAGMA user_version')?.user_version).toBe(BigInt(migrations.length))
  expect(db.all('SELECT * FROM instance_settings')).toEqual([
    { id: 1n, language: 'en', locale: 'en-US' },
  ])
  expect(db.all('SELECT * FROM groups')).toEqual([{ id: 'owner', name: 'owner' }])
  expect(db.all('SELECT * FROM users')).toEqual([])
  expect(db.all('SELECT * FROM memberships')).toEqual([])
})

test('repeated startup preserves renamed identities, memberships and preferences', () => {
  const path = temporaryHome()
  const db = openHome(path)
  try {
    db.exec(`
      INSERT INTO users (id, username, locale) VALUES ('u', 'alice', 'it-IT');
      INSERT INTO groups VALUES ('g', 'Staff');
      INSERT INTO memberships VALUES ('owner', 'u'), ('g', 'u');
      UPDATE users SET username = 'alex';
      UPDATE groups SET name = 'Team' WHERE id = 'g';
      UPDATE instance_settings SET language = 'it';
    `)
  } finally {
    db.close()
  }
  for (let i = 0; i < 2; i++) {
    const reopened = openHome(path)
    try {
      expect(reopened.all('SELECT * FROM users')).toEqual([
        { id: 'u', username: 'alex', active: 1n, language: null, locale: 'it-IT' },
      ])
      expect(
        reopened.all(`SELECT name FROM groups JOIN memberships ON group_id = groups.id
        WHERE user_id = 'u' ORDER BY group_id`),
      ).toEqual([{ name: 'Team' }, { name: 'owner' }])
      expect(reopened.get('SELECT language FROM instance_settings')?.language).toBe('it')
      expect(reopened.get('PRAGMA foreign_keys')?.foreign_keys).toBe(1n)
    } finally {
      reopened.close()
    }
  }
})

test('pending migrations run in order and roll back together with their versions', () => {
  const db = openDatabase(':memory:')
  onTestFinished(() => db.close())
  const initial = 'CREATE TABLE sample (id INTEGER PRIMARY KEY); INSERT INTO sample VALUES (1)'
  migrateHome(db, [initial])
  const steps = [
    initial,
    'UPDATE sample SET id = 2; CREATE TABLE extra (id INTEGER)',
    'INSERT INTO extra SELECT id FROM sample',
  ]
  expect(() => migrateHome(db, [...steps, 'INSERT INTO sample VALUES (2)'])).toThrow(/UNIQUE/)
  expect(db.get('PRAGMA user_version')?.user_version).toBe(1n)
  expect(db.get('SELECT id FROM sample')?.id).toBe(1n)
  expect(db.get("SELECT name FROM sqlite_schema WHERE name = 'extra'")).toBeUndefined()
  migrateHome(db, steps)
  expect(db.get('SELECT id FROM extra')?.id).toBe(2n)
  expect(db.get('PRAGMA user_version')?.user_version).toBe(3n)
})

test('a newer home is rejected without modifying its contents or version', () => {
  const path = temporaryHome()
  const db = openDatabase(path)
  db.exec(
    'CREATE TABLE future (value TEXT); INSERT INTO future VALUES (1); PRAGMA user_version = 99',
  )
  db.close()
  expect(() => openHome(path)).toThrow(/Unsupported home.sqlite schema version 99/)
  const check = openDatabase(path)
  onTestFinished(() => check.close())
  expect(check.get('PRAGMA user_version')?.user_version).toBe(99n)
  expect(check.all('SELECT name FROM sqlite_schema')).toEqual([{ name: 'future' }])
  expect(check.get('SELECT value FROM future')?.value).toBe('1')
})

test('membership requires both identities and a unique pair', () => {
  const db = openHome(':memory:')
  onTestFinished(() => db.close())
  const add = (group: string) => db.run("INSERT INTO memberships VALUES (?, 'u')", group)
  expect(() => add('owner')).toThrow(/FOREIGN KEY/)
  db.exec("INSERT INTO users (id, username) VALUES ('u', 'alice')")
  expect(() => add('missing')).toThrow(/FOREIGN KEY/)
  add('owner')
  expect(() => add('owner')).toThrow(/UNIQUE/)
  expect(() =>
    db.exec("REPLACE INTO users (id, username, active) VALUES ('u', 'alice', 0)"),
  ).toThrow(/FOREIGN KEY/)
  expect(() => db.exec('DELETE FROM users')).toThrow(/FOREIGN KEY/)
})

test('owner identity and the last active membership are protected', () => {
  const db = openHome(':memory:')
  onTestFinished(() => db.close())
  expect(() => db.exec('DELETE FROM groups')).toThrow(/owner group/)
  expect(() => db.exec("UPDATE groups SET name = 'other'")).toThrow(/owner group/)
  expect(() => db.exec("UPDATE groups SET id = 'other'")).toThrow(/immutable/)
  expect(() => db.exec("REPLACE INTO groups VALUES ('other', 'owner')")).toThrow(/owner group/)
  db.exec(`
    INSERT INTO users (id, username, active) VALUES ('a', 'alice', 1), ('b', 'bob', 0);
    INSERT INTO memberships VALUES ('owner', 'a'), ('owner', 'b');
    INSERT INTO groups VALUES ('g', 'Team');
  `)
  expect(() => db.exec("UPDATE users SET id = 'c' WHERE id = 'a'")).toThrow(/immutable/)
  expect(() => db.exec('DELETE FROM memberships')).toThrow(/last active owner/)
  expect(() => db.exec("UPDATE memberships SET group_id = 'g'")).toThrow(/last active owner/)
  expect(() => db.exec('UPDATE users SET active = 0')).toThrow(/last active owner/)
  db.exec("UPDATE users SET active = 1; DELETE FROM memberships WHERE user_id = 'a'")
  expect(db.all('SELECT * FROM active_owners')).toEqual([{ user_id: 'b' }])
})

test('version 1 upgrades without replacing owners or inventing credentials', () => {
  const path = temporaryHome()
  const original = openDatabase(path)
  try {
    migrateHome(original, migrations.slice(0, 1))
    original.exec(`
      INSERT INTO users (id, username) VALUES ('u', 'alice');
      INSERT INTO memberships VALUES ('owner', 'u');
    `)
  } finally {
    original.close()
  }
  const upgraded = openHome(path)
  onTestFinished(() => upgraded.close())
  expect(upgraded.get('PRAGMA user_version')?.user_version).toBe(BigInt(migrations.length))
  expect(upgraded.all('SELECT * FROM active_owners')).toEqual([{ user_id: 'u' }])
  expect(upgraded.all('SELECT * FROM local_credentials')).toEqual([])
})
