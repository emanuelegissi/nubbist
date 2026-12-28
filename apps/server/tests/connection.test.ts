import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { openDatabase } from '../src/sqlite.js'

test('committed data survives closing and reopening a database', ({ onTestFinished }) => {
  const directory = mkdtempSync(join(tmpdir(), 'nubbist-'))
  onTestFinished(() => rmSync(directory, { recursive: true }))
  const path = join(directory, 'test.sqlite')
  const writer = openDatabase(path)
  try {
    writer.transaction(() => {
      writer.exec('CREATE TABLE sample (id INTEGER PRIMARY KEY)')
      writer.run('INSERT INTO sample VALUES (?)', 1n)
    })
  } finally {
    writer.close()
  }

  const reader = openDatabase(path)
  try {
    expect(reader.get('SELECT id FROM sample')?.id).toBe(1n)
    expect(reader.get('PRAGMA foreign_keys')?.foreign_keys).toBe(1n)
  } finally {
    reader.close()
  }
})
