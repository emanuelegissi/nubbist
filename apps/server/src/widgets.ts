import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import type { FastifyInstance } from 'fastify'

function digest(text: string) {
  return createHash('sha256').update(text).digest('base64')
}

async function readField() {
  const root = new URL('../../../widgets/field/training-duration/dist/', import.meta.url)
  try {
    const script = await readFile(new URL('index.js', root), 'utf8')
    const metadata = JSON.parse(await readFile(new URL('manifest.json', root), 'utf8'))
    return { script, manifest: { ...metadata, hash: digest(script) } }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

// Only the local Table and Training duration builds are approved in this prototype.
async function bundle() {
  const root = new URL('../../../widgets/application/table/dist/', import.meta.url)
  const script = await readFile(new URL('table.js', root), 'utf8')
  const style = await readFile(new URL('table.css', root), 'utf8')
  const field = await readField()
  const hashes = {
    script: digest(script),
    style: digest(style),
    field: field?.manifest ?? null,
  }
  const revision = createHash('sha256').update(JSON.stringify(hashes)).digest('hex')
  return { revision, hashes, assets: { script, style, field: field?.script ?? null } }
}

export function registerWidgets(app: FastifyInstance) {
  app.get('/api/widgets/table', async (_, reply) => {
    const { revision, hashes } = await bundle()
    reply.header('Cache-Control', 'no-store')
    return {
      id: 'org.nubbist.table',
      v: 0,
      capabilities: ['courses', 'selectedRecord', 'updateDuration'],
      revision,
      ...hashes,
    }
  })
  app.get<{ Params: { revision: string } }>(
    '/api/widgets/table/:revision',
    async (request, reply) => {
      const { revision, assets } = await bundle()
      if (revision !== request.params.revision) return reply.code(404).send()
      reply.header('Cache-Control', 'public, max-age=31536000, immutable')
      return assets
    },
  )
}
