import { DatabaseSync, type SQLInputValue } from 'node:sqlite'

export { constants } from 'node:sqlite'

function validateBindings(values: SQLInputValue[]) {
  for (const value of values) {
    if (typeof value !== 'number') continue
    if (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value))) {
      throw new RangeError('Bind finite numbers and use bigint for large integers')
    }
  }
}

export function openDatabase(path: string, mode?: 'snapshot' | 'managed') {
  const db = new DatabaseSync(path, {
    readOnly: mode === 'snapshot',
    allowExtension: false,
    defensive: true,
    enableForeignKeyConstraints: true,
    readBigInts: true,
  })

  if (mode === 'snapshot' || mode === 'managed') {
    try {
      db.exec('PRAGMA trusted_schema = OFF')
      if (db.prepare('PRAGMA trusted_schema').get()?.trusted_schema !== 0n)
        throw new Error('Cannot disable trusted schema')
    } catch (error) {
      db.close()
      throw error
    }
  }

  return {
    close: db.close.bind(db),
    exec: db.exec.bind(db),
    setAuthorizer: db.setAuthorizer.bind(db),

    all(sql: string, ...values: SQLInputValue[]) {
      validateBindings(values)
      return db.prepare(sql).all(...values)
    },

    get(sql: string, ...values: SQLInputValue[]) {
      validateBindings(values)
      return db.prepare(sql).get(...values)
    },

    run(sql: string, ...values: SQLInputValue[]) {
      validateBindings(values)
      return db.prepare(sql).run(...values)
    },

    // Synchronous work only. A failed COMMIT can leave the transaction open.
    transaction(work: () => undefined) {
      db.exec('BEGIN')
      try {
        work()
        db.exec('COMMIT')
      } catch (error) {
        if (db.isTransaction) db.exec('ROLLBACK')
        throw error
      }
    },
  }
}
