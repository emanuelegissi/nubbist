import { documentChange } from '@nubbist/contracts/admin'
import { courseQuery } from '@nubbist/contracts/query'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { projectPages, type registerTestPages, type TestPages } from './access.ts'
import { AdminError, administration } from './administration.ts'
import { readCourses, type TestCourseGrant } from './courses.ts'
import { openManagedDocument } from './document.ts'
import type { SchemaReport } from './inspection.ts'
import { documentRegistry, isDocumentId } from './registry.ts'
import { type Home, resolveUser } from './sessions.ts'

export type TestDocument = ReturnType<typeof registerTestPages>
export type TestRuntime = { pages?: TestPages; courseGrant?: TestCourseGrant }

type ReadToken = (request: FastifyRequest) => string | undefined
type Target = { Params: { id: string } }
type RuntimeRequest = Target & { Querystring: { pageId?: unknown } }
type PreviewRequest = RuntimeRequest & { Params: { userId: string } }
type Grant = { Params: { id: string; kind: string; subject: string } }

// Home contains the importer's own reports. Legacy placeholders have none.
function reviewable(report: SchemaReport | undefined) {
  return (
    Array.isArray(report?.sources) &&
    report.sources.length > 0 &&
    report.sources.every(
      (source) =>
        source &&
        typeof source.name === 'string' &&
        ['potentially_editable', 'requires_mapping', 'read_only'].includes(source.compatibility) &&
        Array.isArray(source.columns) &&
        source.columns.length > 0 &&
        Array.isArray(source.diagnostics) &&
        !source.diagnostics.some((d) => d?.code === 'reserved_name'),
    )
  )
}

const accessible = `SELECT d.id,d.name FROM documents d WHERE d.state='active'
    AND EXISTS (SELECT 1 FROM document_grants g WHERE g.document_id=d.id
      AND (g.user_id=? OR g.group_id IN (SELECT group_id FROM memberships WHERE user_id=?)))`

function admitted(db: Home, user: string, id: string) {
  return isDocumentId(id) && db.get(`${accessible} AND d.id=?`, user, user, id)
}

function currentPages(db: Home, user: string, document: TestDocument, pageId: unknown) {
  if (pageId !== undefined && (typeof pageId !== 'string' || !pageId.trim()))
    return { status: 400, error: 'invalid_query' } as const
  const memberships = db.all('SELECT group_id FROM memberships WHERE user_id=?', user)
  const groups = new Set(memberships.map((row) => String(row.group_id)))
  const result = projectPages(user, groups, document, pageId)
  if (pageId !== undefined && !result.requested)
    return { status: 404, error: 'page_not_found' } as const
  return result
}

// Mounted inside the owner-only plugin. A review decision never grants admission.
export function registerDocumentAdmin(
  app: FastifyInstance,
  db: Home,
  readToken: ReadToken,
  directory?: string,
  testDocument?: TestDocument,
) {
  if (testDocument) {
    app.get<PreviewRequest>('/documents/:id/preview/:userId', async (request, reply) => {
      const { id, userId } = request.params
      if (
        id !== testDocument.id ||
        !admitted(db, userId, id) ||
        !db.get('SELECT 1 FROM users WHERE id=? AND active=1', userId)
      )
        return reply.code(404).send({ error: 'preview_unavailable' })

      const result = currentPages(db, userId, testDocument, request.query.pageId)
      if ('error' in result) return reply.code(result.status).send({ error: result.error })
      const { requested } = result
      if (!requested) return {}
      return {
        page: requested.id,
        links: requested.links?.map((link) => link.id),
        actions: requested.actions?.map((action) => action.id),
        widgets: requested.widgets?.map((widget) => ({
          id: widget.id,
          fields: widget.fields?.map((field) => field.id),
        })),
      }
    })
  }

  function requireDocument(id: string) {
    const row = isDocumentId(id) && db.get('SELECT state FROM documents WHERE id = ?', id)
    if (!row) throw new AdminError(404, 'document_not_found')
    return row
  }

  app.get('/documents', async (request) =>
    documentRegistry(db, readToken(request))
      .list()
      .map((row) => ({ ...row, registeredAt: Number(row.registeredAt) })),
  )

  app.get<Target>('/documents/:id/report', async (request) => {
    const { id } = request.params
    requireDocument(id)
    const report = documentRegistry(db, readToken(request)).report(id)
    if (!report) throw new AdminError(404, 'report_not_found')
    return report
  })

  app.patch<Target>('/documents/:id', async (request, reply) => {
    const { id } = request.params
    const input = documentChange.safeParse(request.body)
    if (!input.success) throw new AdminError(400, 'invalid_request')
    const { state } = input.data
    const token = readToken(request)
    const admin = administration(db, token, request.headers['x-nubbist-user'])
    admin.write(state === 'active' ? 'document.activate' : 'document.pending_review', id, () => {
      if (requireDocument(id).state === state) return false
      if (state === 'active') {
        const report = documentRegistry(db, token).report(id)
        if (!directory || !reviewable(report)) throw new AdminError(409, 'incomplete_registration')
        try {
          openManagedDocument(directory, id).close()
        } catch {
          throw new AdminError(409, 'document_unavailable')
        }
      }
      db.run('UPDATE documents SET state=? WHERE id=?', state, id)
    })
    return reply.code(204).send()
  })

  app.get<Target>('/documents/:id/grants', async (request) => {
    const { id } = request.params
    requireDocument(id)
    return db.all(
      `SELECT user_id AS userId, group_id AS groupId FROM document_grants
      WHERE document_id=? ORDER BY user_id,group_id`,
      id,
    )
  })

  app.route<Grant>({
    method: ['PUT', 'DELETE'],
    url: '/documents/:id/grants/:kind/:subject',
    async handler(request, reply) {
      const { id, kind, subject } = request.params
      if ((kind !== 'users' && kind !== 'groups') || request.body !== undefined)
        throw new AdminError(400, 'invalid_request')
      const grant = request.method === 'PUT'
      const user = kind === 'users' ? subject : undefined
      const group = kind === 'groups' ? subject : undefined
      const admin = administration(db, readToken(request), request.headers['x-nubbist-user'])
      admin.write(
        grant ? 'document.grant' : 'document.revoke',
        id,
        () => {
          requireDocument(id)
          if (user && !db.get('SELECT 1 FROM users WHERE id=?', user))
            throw new AdminError(404, 'user_not_found')
          if (group && !db.get('SELECT 1 FROM groups WHERE id=?', group))
            throw new AdminError(404, 'group_not_found')
          const sql = grant
            ? 'INSERT INTO document_grants(document_id,user_id,group_id) VALUES(?,?,?) ON CONFLICT DO NOTHING'
            : 'DELETE FROM document_grants WHERE document_id=? AND user_id IS ? AND group_id IS ?'
          if (!db.run(sql, id, user ?? null, group ?? null).changes) return false
        },
        user,
        group,
      )
      return reply.code(204).send()
    },
  })
}

// Directory reads and record queries share the same live admission check.
export function registerRuntimeDocuments(
  app: FastifyInstance,
  db: Home,
  readToken: ReadToken,
  directory?: string,
  document?: TestDocument,
  courseGrant?: TestCourseGrant,
) {
  function identity(request: FastifyRequest) {
    const token = readToken(request)
    return token && resolveUser(db, token)?.id
  }
  app.get('/documents', async (request, reply) => {
    const user = identity(request)
    if (!user) return reply.code(401).send({ error: 'authentication_failed' })
    return db.all(`${accessible} ORDER BY d.name,d.id`, user, user)
  })
  app.get<Target>('/documents/:id', async (request, reply) => {
    const user = identity(request)
    if (!user) return reply.code(401).send({ error: 'authentication_failed' })
    const { id } = request.params
    const row = admitted(db, String(user), id)
    return row || reply.code(404).send({ error: 'document_not_found' })
  })

  if (document) {
    app.get<RuntimeRequest>('/documents/:id/runtime', async (request, reply) => {
      const user = identity(request)
      if (typeof user !== 'string') return reply.code(401).send({ error: 'authentication_failed' })
      const { id } = request.params
      if (id !== document.id || !admitted(db, user, id))
        return reply.code(404).send({ error: 'document_not_found' })
      const result = currentPages(db, user, document, request.query.pageId)
      if ('error' in result) return reply.code(result.status).send({ error: result.error })
      return result
    })
  }

  if (!directory || !courseGrant) return
  app.post<Target>('/documents/:id/query', { bodyLimit: 4096 }, async (request, reply) => {
    const user = identity(request)
    if (typeof user !== 'string') return reply.code(401).send({ error: 'authentication_failed' })
    const { id } = request.params
    const grant = admitted(db, user, id) && courseGrant()
    if (!grant || grant.userId !== user || grant.documentId !== id)
      return reply.code(404).send({ error: 'document_not_found' })
    const parsed = courseQuery.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_query' })
    try {
      return readCourses(directory, id, parsed.data)
    } catch {
      return reply.code(409).send({ error: 'document_unavailable' })
    }
  })
}
