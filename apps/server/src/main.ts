import { resolve } from 'node:path'
import { createServer } from './server.ts'

const webRoot = process.argv.includes('--dev')
  ? undefined
  : resolve(import.meta.dirname, '../../web/dist')
const server = createServer(webRoot)
const address = await server.listen({ host: '127.0.0.1', port: 3000 })
console.log(`Nubbist: ${address}`)
