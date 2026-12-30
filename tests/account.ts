import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { test } from '@playwright/test'
import { createFirstOwner } from '../apps/server/src/credentials.js'
import { openHome } from '../apps/server/src/home.js'
import { createServer } from '../apps/server/src/server.js'

export const accountTest = test.extend<{
  account: { origin: string; password: string; db: ReturnType<typeof openHome> }
}>({
  account: async ({ page }, use) => {
    const directory = mkdtempSync(resolve(tmpdir(), 'nubbist-shell-'))
    const home = resolve(directory, 'home.sqlite')
    const password = crypto.randomUUID()
    const db = openHome(home)
    const app = createServer(resolve('apps/web/dist'), undefined, undefined, {
      home,
      loopbackHttp: true,
    })
    try {
      await createFirstOwner(db, 'alice', password)
      const origin = await app.listen({ host: '127.0.0.1', port: 0 })
      await use({ origin, password, db })
    } finally {
      await page.close()
      app.server.closeAllConnections()
      await app.close()
      db.close()
      rmSync(directory, { recursive: true })
    }
  },
})
