import { dirname } from 'node:path'
import fastifyStatic from '@fastify/static'
import Fastify from 'fastify'
import { registerSessionApi } from './auth.ts'
import type { TestCourseGrant } from './courses.ts'
import { openHome } from './home.ts'
import { recoverDocumentImports } from './import.ts'
import { defaultSnapshotBytes } from './snapshots.ts'
import { registerTraining } from './training.ts'
import { registerUnits } from './units.ts'
import { registerWidgets } from './widgets.ts'

export function createServer(
  webRoot?: string,
  fixture = ':memory:',
  units = ':memory:',
  { home = ':memory:', loopbackHttp = false, snapshotMaxBytes = defaultSnapshotBytes } = {},
  testCourseGrant?: TestCourseGrant,
) {
  if (!Number.isSafeInteger(snapshotMaxBytes) || snapshotMaxBytes < 1)
    throw new RangeError('Invalid snapshot size limit')
  const app = Fastify()
  const db = openHome(home)
  app.addHook('onClose', async () => db.close())
  if (home !== ':memory:') {
    app.addHook('onListen', async () => {
      try {
        recoverDocumentImports(db, dirname(home))
      } catch {
        console.error('Document import cleanup incomplete. Check instance storage before retrying.')
      }
    })
  }
  app.register(registerSessionApi, {
    prefix: '/api',
    db,
    loopbackHttp,
    snapshotMaxBytes,
    testCourseGrant,
    instanceDirectory: home === ':memory:' ? undefined : dirname(home),
  })
  registerWidgets(app)
  registerTraining(app, fixture)
  registerUnits(app, units)
  app.addHook('onSend', async (_, reply) => {
    reply.header('Content-Security-Policy', "frame-src 'none'; frame-ancestors 'none'")
    reply.header('X-Content-Type-Options', 'nosniff')
  })
  app.get('/api/health', async () => ({ status: 'ok' }))
  if (webRoot) app.register(fastifyStatic, { root: webRoot })
  return app
}
