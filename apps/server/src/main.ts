import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { openHome } from './home.ts'
import { createServer } from './server.ts'

const webRoot = process.argv.includes('--dev')
  ? undefined
  : resolve(import.meta.dirname, '../../web/dist')
const directory = resolve(import.meta.dirname, '../../../.nubbist')
const memory = process.argv.includes('--memory')
if (!memory) mkdirSync(directory, { recursive: true })
openHome(memory ? ':memory:' : resolve(directory, 'home.sqlite')).close()
const server = createServer(
  webRoot,
  memory ? ':memory:' : resolve(directory, 'training.sqlite'),
  memory ? ':memory:' : resolve(directory, 'units.sqlite'),
)
const address = await server.listen({ host: '127.0.0.1', port: 3000 })
console.log(`Nubbist: ${address}`)
