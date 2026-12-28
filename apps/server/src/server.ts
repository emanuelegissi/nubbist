import fastifyStatic from '@fastify/static'
import Fastify from 'fastify'
import { registerTraining } from './training.ts'
import { registerUnits } from './units.ts'
import { registerWidgets } from './widgets.ts'

export function createServer(webRoot?: string, fixture = ':memory:', units = ':memory:') {
  const app = Fastify()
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
