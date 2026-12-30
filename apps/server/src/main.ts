import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { createServer } from './server.ts'
import { cleanupAbandonedSnapshots } from './snapshots.ts'

const webRoot = process.argv.includes('--dev')
  ? undefined
  : resolve(import.meta.dirname, '../../web/dist')
const directory = resolve(import.meta.dirname, '../../../.nubbist')
const memory = process.argv.includes('--memory')
if (!memory) mkdirSync(directory, { recursive: true, mode: 0o700 })
const server = createServer(
  webRoot,
  memory ? ':memory:' : resolve(directory, 'training.sqlite'),
  memory ? ':memory:' : resolve(directory, 'units.sqlite'),
  {
    home: memory ? ':memory:' : resolve(directory, 'home.sqlite'),
    loopbackHttp: process.argv.includes('--dev') || process.argv.includes('--loopback-http'),
  },
)
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close())
}
const address = await server.listen({ host: '127.0.0.1', port: 3000 })
// Only sweep after acquiring the service port so a second launch cannot disrupt staging.
if (!memory) cleanupAbandonedSnapshots(directory)
console.log(`Nubbist: ${address}`)
