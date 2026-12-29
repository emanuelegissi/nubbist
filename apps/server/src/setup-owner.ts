import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { stdin, stdout } from 'node:process'
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { createFirstOwner, hasOwner } from './credentials.ts'
import { openHome } from './home.ts'

async function promptOwner() {
  let hidden = false
  const output = new Writable({
    write(chunk, _, done) {
      if (!hidden) stdout.write(chunk)
      done()
    },
  })
  const terminal = createInterface({ input: stdin, output, terminal: true, historySize: 0 })
  // Mute synchronously so a paste spanning multiple lines cannot echo a password.
  terminal.once('line', () => {
    hidden = true
  })
  terminal.on('SIGINT', () => terminal.close())
  try {
    const lines = terminal[Symbol.asyncIterator]()
    stdout.write('Username: ')
    const username = (await lines.next()).value?.trim()
    if (!username) return
    stdout.write('Password: ')
    const password = (await lines.next()).value
    if (!password) return
    stdout.write('\nConfirm password: ')
    const confirmation = (await lines.next()).value
    if (password !== confirmation) return
    return { username, password }
  } finally {
    terminal.close()
    stdout.write('\n')
  }
}

async function setup() {
  if (process.argv.length !== 2 || !stdin.isTTY || !stdout.isTTY) {
    return 'Run npm run setup-owner without arguments in an interactive terminal.'
  }
  const directory = resolve(import.meta.dirname, '../../../.nubbist')
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const db = openHome(resolve(directory, 'home.sqlite'))
  try {
    if (hasOwner(db)) return 'Owner already configured.'
    const input = await promptOwner()
    if (!input) return 'Enter a username and matching nonempty passwords.'
    await createFirstOwner(db, input.username, input.password)
  } finally {
    db.close()
  }
}

const failure = await setup().catch(() => 'Owner setup failed or was cancelled.')
if (failure) {
  console.error(failure)
  process.exitCode = 1
} else {
  console.log('First owner created.')
}
