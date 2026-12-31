import { randomUUID } from 'node:crypto'
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { administration } from './administration.ts'
import type { Home } from './sessions.ts'
import { openDatabase } from './sqlite.ts'

export const defaultSnapshotBytes = 64 * 1024 * 1024

export type SnapshotFailure = {
  ok: false
  code:
    | 'authentication_failed'
    | 'owner_required'
    | 'snapshot_empty'
    | 'snapshot_too_large'
    | 'snapshot_invalid'
    | 'snapshot_integrity_failed'
    | 'snapshot_foreign_key_failed'
    | 'snapshot_storage_failed'
}

export type Staged = {
  ok: true
  readonly path: string
  applicationId: bigint
  userVersion: bigint
  dispose: () => void
}

// Only the original, undisposed staging result can reopen its private copy.
const stagedPaths = new WeakMap<Staged, string>()

export function openStagedSnapshot(snapshot: Staged) {
  const path = stagedPaths.get(snapshot)
  if (!path) throw new Error('snapshot_unavailable')
  return openDatabase(path, 'snapshot')
}

// Single-service startup only. Each private directory includes any SQLite sidecars.
export function cleanupAbandonedSnapshots(instanceDirectory: string) {
  for (const entry of readdirSync(instanceDirectory, { withFileTypes: true })) {
    if (
      !entry.isDirectory() ||
      !/^\.snapshot-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(entry.name)
    )
      continue
    const directory = join(instanceDirectory, entry.name)
    if (
      readdirSync(directory).every((name) => /^snapshot\.sqlite(?:-wal|-shm|-journal)?$/.test(name))
    )
      rmSync(directory, { recursive: true, force: true })
  }
}

function validate(path: string, size: number) {
  const db = openDatabase(path, 'snapshot')
  try {
    // SQLite can ignore trailing partial pages. Require an exact standalone image.
    const pageSize = db.get('PRAGMA page_size')?.page_size
    const pages = db.get('PRAGMA page_count')?.page_count
    if (
      typeof pageSize !== 'bigint' ||
      typeof pages !== 'bigint' ||
      pageSize * pages !== BigInt(size)
    )
      return { ok: false, code: 'snapshot_invalid' } as const
    // A clean integrity check returns a single "ok". Stop at the first violation.
    if (db.get('PRAGMA integrity_check')?.integrity_check !== 'ok')
      return { ok: false, code: 'snapshot_integrity_failed' } as const
    if (db.get('PRAGMA foreign_key_check'))
      return { ok: false, code: 'snapshot_foreign_key_failed' } as const
    const applicationId = db.get('PRAGMA application_id')?.application_id
    const userVersion = db.get('PRAGMA user_version')?.user_version
    if (typeof applicationId !== 'bigint' || typeof userVersion !== 'bigint')
      return { ok: false, code: 'snapshot_invalid' } as const
    return { ok: true, applicationId, userVersion } as const
  } finally {
    db.close()
  }
}

export function stageSnapshot(
  home: Home,
  token: string,
  snapshot: Uint8Array,
  {
    instanceDirectory,
    maxBytes = defaultSnapshotBytes,
  }: { instanceDirectory: string; maxBytes?: number },
): Staged | SnapshotFailure {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1)
    throw new RangeError('Invalid snapshot size limit')
  const admin = administration(home, token)
  let cleanup: (() => void) | undefined
  try {
    admin.owner()
    if (!(snapshot instanceof Uint8Array)) return { ok: false, code: 'snapshot_invalid' }
    if (!snapshot.byteLength) return { ok: false, code: 'snapshot_empty' }
    if (snapshot.byteLength > maxBytes) return { ok: false, code: 'snapshot_too_large' }

    const directory = join(instanceDirectory, `.snapshot-${randomUUID()}`)
    mkdirSync(directory, { mode: 0o700 })
    const dispose = () => rmSync(directory, { recursive: true, force: true })
    cleanup = dispose
    const path = join(directory, 'snapshot.sqlite')
    writeFileSync(path, snapshot, { flag: 'wx', mode: 0o600 })
    let result: ReturnType<typeof validate>
    try {
      result = validate(path, snapshot.byteLength)
    } catch {
      return { ok: false, code: 'snapshot_invalid' }
    }
    if (!result.ok) return result
    admin.owner()
    const staged: Staged = {
      ...result,
      path,
      dispose() {
        stagedPaths.delete(staged)
        dispose()
      },
    }
    stagedPaths.set(staged, path)
    cleanup = undefined
    return staged
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === 'authentication_failed' || error.message === 'owner_required')
    )
      return { ok: false, code: error.message }
    return { ok: false, code: 'snapshot_storage_failed' }
  } finally {
    cleanup?.()
  }
}
