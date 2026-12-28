import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import type { FastifyInstance } from 'fastify'

const courses = {
  safety: [
    { key: '101', title: 'Fire safety', startsOn: '2027-01-12' },
    { key: '102', title: 'First aid', startsOn: '2027-02-08' },
    { key: '103', title: 'Risk assessment', startsOn: '2027-03-16' },
  ],
  technical: [
    { key: '201', title: 'Data analysis', startsOn: '2027-01-18' },
    { key: '202', title: 'Network basics', startsOn: '2027-02-12' },
    { key: '203', title: 'Database design', startsOn: '2027-03-22' },
  ],
}

function digest(text: string) {
  return createHash('sha256').update(text).digest('base64')
}

// The local Table build is the only approved package in this prototype.
async function bundle() {
  const root = new URL('../../../widgets/application/table/dist/', import.meta.url)
  const script = await readFile(new URL('table.js', root), 'utf8')
  const style = await readFile(new URL('table.css', root), 'utf8')
  const hashes = { script: digest(script), style: digest(style) }
  const revision = createHash('sha256')
    .update(hashes.script + hashes.style)
    .digest('hex')
  return { revision, hashes, assets: { script, style } }
}

export function registerWidgets(app: FastifyInstance) {
  app.get('/api/widgets/table', async (_, reply) => {
    const { revision, hashes } = await bundle()
    reply.header('Cache-Control', 'no-store')
    return {
      id: 'org.nubbist.table',
      v: 0,
      capabilities: ['courses', 'selectedRecord'],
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
  for (const [group, rows] of Object.entries(courses)) {
    app.get(`/api/fixtures/${group}`, async () => rows)
  }
}
