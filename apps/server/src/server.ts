import fastifyStatic from '@fastify/static'
import Fastify from 'fastify'

export function createServer(webRoot?: string) {
  const app = Fastify()
  app.get('/api/health', async () => ({ status: 'ok' }))
  if (webRoot) app.register(fastifyStatic, { root: webRoot })
  return app
}
