import {
  closeSync,
  constants,
  copyFileSync,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  rmdirSync,
  unlinkSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { openManagedDocument } from './document.ts'
import { inspectSchema, type SchemaReport } from './inspection.ts'
import { documentRegistry, isDocumentId, managedDocumentPath } from './registry.ts'
import type { Home } from './sessions.ts'
import { type SnapshotFailure, stageSnapshot } from './snapshots.ts'

type FailureCode =
  | SnapshotFailure['code']
  | 'invalid_document_name'
  | 'reserved_name'
  | 'incompatible_schema'
  | 'inspection_failed'
  | 'document_exists'
  | 'storage_failed'
  | 'metadata_failed'
  | 'reopen_failed'
  | 'registration_failed'

type ImportResult = (
  | { ok: true; id: string; report: SchemaReport }
  | { ok: false; code: FailureCode }
) & { cleanupPending?: true }

function sync(path: string) {
  const fd = openSync(path, 'r')
  try {
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
}

function stat(path: string) {
  return lstatSync(path, { bigint: true, throwIfNoEntry: false })
}

const sidecars = ['-journal', '-wal', '-shm']

// A private hard link is proof of ownership across a process crash. Never
// infer ownership from a missing registration or a matching filename alone.
function release(home: Home, root: string, id: string) {
  const work = join(root, `.import-${id}`)
  const relative = managedDocumentPath(id)
  const copy = join(work, relative)
  const final = join(root, relative)
  const parent = dirname(copy)
  if (!stat(work)?.isDirectory()) return
  if (readdirSync(work).some((name) => name !== 'documents'))
    throw new Error('unexpected_import_files')
  const folder = stat(parent)
  if (folder) {
    if (!folder.isDirectory()) throw new Error('unexpected_import_files')
    const allowed = ['', ...sidecars].map((suffix) => `${id}.sqlite${suffix}`)
    const entries = readdirSync(parent, { withFileTypes: true })
    if (entries.some((entry) => !entry.isFile() || !allowed.includes(entry.name)))
      throw new Error('unexpected_import_files')

    const original = stat(copy)
    if (original) {
      if (!stat(dirname(final))?.isDirectory()) throw new Error('storage_failed')
      const current = stat(final)
      const same = current?.isFile() && current.dev === original.dev && current.ino === original.ino
      const registered = home.get('SELECT 1 FROM documents WHERE id = ?', id)
      if (registered && !same) throw new Error('managed_file_mismatch')
      if (!registered && same) {
        unlinkSync(final)
        sync(dirname(final))
      }
    }
    for (const entry of entries) unlinkSync(join(parent, entry.name))
    rmdirSync(parent)
  }
  rmdirSync(work)
}

// Run only at single-service startup, after binding the service port.
export function recoverDocumentImports(home: Home, instanceDirectory: string) {
  let incomplete = false
  for (const entry of readdirSync(instanceDirectory, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith('.import-')) continue
    const id = entry.name.slice('.import-'.length)
    if (!isDocumentId(id)) continue
    try {
      release(home, instanceDirectory, id)
    } catch {
      incomplete = true
    }
  }
  if (incomplete) throw new Error('import_cleanup_incomplete')
}

export function importDocument(
  home: Home,
  token: string,
  name: string,
  bytes: Uint8Array,
  options: { instanceDirectory: string; maxBytes?: number },
): ImportResult {
  let staged: ReturnType<typeof stageSnapshot>
  try {
    staged = stageSnapshot(home, token, bytes, options)
  } catch (error) {
    if (error instanceof RangeError) throw error
    return { ok: false, code: 'snapshot_storage_failed', cleanupPending: true }
  }
  if (!staged.ok) return staged
  const root = options.instanceDirectory
  let owned: string | undefined
  let code: FailureCode = 'inspection_failed'
  let result: ImportResult
  try {
    const report = inspectSchema(staged)
    if (
      report.sources.some((source) => source.diagnostics.some((d) => d.code === 'reserved_name'))
    ) {
      result = { ok: false, code: 'reserved_name' }
    } else if (
      !report.sources.length ||
      report.sources.some((source) => source.compatibility === 'unsupported')
    ) {
      result = { ok: false, code: 'incompatible_schema' }
    } else {
      code = 'registration_failed'
      const id = documentRegistry(home, token).create(name, {
        report,
        prepare(id) {
          code = 'storage_failed'
          const relative = managedDocumentPath(id)
          const final = join(root, relative)
          const directory = dirname(final)
          mkdirSync(directory, { recursive: true, mode: 0o700 })
          if (!stat(directory)?.isDirectory()) throw new Error('storage_failed')
          const work = join(root, `.import-${id}`)
          mkdirSync(work, { mode: 0o700 })
          owned = id
          const copy = join(work, relative)
          mkdirSync(dirname(copy), { mode: 0o700 })
          copyFileSync(staged.path, copy, constants.COPYFILE_EXCL)
          code = 'metadata_failed'
          openManagedDocument(work, id, 'initialize').close()
          code = 'reopen_failed'
          openManagedDocument(work, id).close()

          code = 'storage_failed'
          if (sidecars.some((suffix) => stat(copy + suffix) || stat(final + suffix)))
            throw new Error('storage_failed')
          sync(copy)
          sync(dirname(copy))
          sync(work)
          sync(root)
          // Publish only the already verified file. link never replaces an existing path.
          linkSync(copy, final)
          sync(directory)
          code = 'registration_failed'
        },
      })
      result = { ok: true, id, report }
    }
  } catch (error) {
    if (error instanceof Error) {
      if (
        error.message === 'authentication_failed' ||
        error.message === 'owner_required' ||
        error.message === 'reserved_name' ||
        error.message === 'document_exists'
      )
        code = error.message
      else if (error.message === 'Invalid document name') code = 'invalid_document_name'
      else if ((error as NodeJS.ErrnoException).code === 'EEXIST') code = 'document_exists'
    }
    result = { ok: false, code }
  }
  // A cleanup problem after commit must not make a completed import look retryable.
  try {
    if (owned) release(home, root, owned)
  } catch {
    result.cleanupPending = true
  }
  try {
    staged.dispose()
  } catch {
    result.cleanupPending = true
  }
  return result
}
