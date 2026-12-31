import { readFileSync } from 'node:fs'
import { expect, type Page } from '@playwright/test'
import { openDatabase } from '../apps/server/src/sqlite.js'
import { accountTest as test } from './account.js'

const name = 'Città, formazione'
const endpoint = '/api/admin/documents'
function snapshot() {
  const path = test.info().outputPath('training.sqlite')
  const db = openDatabase(path)
  try {
    db.exec(`CREATE TABLE "Corsi & <Safety>" (id INTEGER PRIMARY KEY, titolo TEXT NOT NULL) STRICT;
      CREATE TABLE iscrizioni (corso INTEGER REFERENCES "Corsi & <Safety>" ON DELETE CASCADE);
      CREATE VIEW elenco AS SELECT titolo FROM "Corsi & <Safety>"`)
  } finally {
    db.close()
  }
  return {
    name: 'training.sqlite',
    mimeType: 'application/octet-stream',
    buffer: readFileSync(path),
  }
}

async function start(page: Page, account: { origin: string; password: string }, it = false) {
  await page.goto(account.origin)
  await page.locator('[name=username]').fill('alice')
  await page.locator('[name=password]').fill(account.password)
  await page.locator('[name=password]').press('Enter')
  await page.getByRole('link', { name: it ? 'Amministrazione' : 'Administration' }).press('Enter')
  await page.getByRole('tab', { name: it ? 'Documenti' : 'Documents' }).press('Enter')
  await expect(page.getByText(it ? 'Nessun documento.' : 'No documents yet.')).toBeVisible()
  await page.locator('[name=name]').fill(name)
  await page.locator('[name=snapshot]').setInputFiles(snapshot())
}
test('review authored schema, activate, suspend and reactivate with retained grants', async ({
  page,
  account,
}) => {
  await start(page, account)
  await page.getByRole('button', { name: 'Upload' }).press('Enter')
  const row = page.getByRole('row').filter({ hasText: name })
  await expect(row).toContainText('Pending review')
  const review = row.getByRole('button', { name: 'Review' })
  await review.press('Enter')
  const dialog = page.getByRole('dialog')
  await dialog.locator('summary').first().press('Enter')
  await expect(dialog.locator('pre').first()).toContainText('CREATE TABLE "Corsi & <Safety>"')
  await expect(dialog).toContainText('titolo · TEXT → TEXT · NOT NULL')
  await dialog.locator('summary').last().press('Enter')
  await expect(dialog).toContainText('ON DELETE CASCADE')
  await expect(dialog.getByText(/Review foreign key/)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(review).toBeFocused()
  const id = String(account.db.get('SELECT id FROM documents')?.id)
  const runtime = async () => (await page.request.get(`${account.origin}/api/documents`)).json()
  await page.request.put(`${account.origin}${endpoint}/${id}/grants/groups/owner`, {
    headers: { origin: account.origin },
  })
  expect(await runtime()).toEqual([])
  for (const active of [true, false, true]) {
    await review.press('Enter')
    await dialog
      .getByRole('button', { name: active ? 'Activate document' : 'Return to review' })
      .click()
    await expect(dialog).toHaveCount(0)
    await expect(row).toContainText(active ? 'Active' : 'Pending review')
    await expect(review).toBeFocused()
    expect(await runtime()).toEqual(active ? [{ id, name }] : [])
  }
})
test('lost upload response reloads the committed list and never repeats the POST', async ({
  page,
  account,
}) => {
  await start(page, account)
  let posts = 0
  await page.route('**/api/admin/documents', async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    posts++
    const response = await route.fetch()
    expect(response.status()).toBe(201)
    await route.abort()
  })
  await page.getByRole('button', { name: 'Upload' }).click()
  await expect(page.getByRole('alert')).toContainText('outcome unknown')
  await expect(page.getByRole('row').filter({ hasText: name })).toHaveCount(1)
  await expect(page.locator('[name=snapshot]')).toHaveValue('')
  expect(posts).toBe(1)
})
test('changing to a different owner before upload clears the form and rejects the stale actor', async ({
  page,
  account,
}) => {
  await start(page, account)
  account.db.exec(
    "INSERT INTO users(id,username) VALUES('b','bob'); INSERT INTO memberships VALUES('owner','b'); UPDATE sessions SET user_id='b'",
  )
  await page.getByRole('button', { name: 'Upload' }).click()
  await expect(page.getByRole('heading', { name: 'bob' })).toBeVisible()
  await expect(page.locator('[name=snapshot]')).toHaveCount(0)
  expect(account.db.all('SELECT id FROM documents')).toEqual([])
})
test('revoking owner membership while reading a report closes it without activating', async ({
  page,
  account,
}) => {
  await start(page, account)
  await page.getByRole('button', { name: 'Upload' }).click()
  await page.getByRole('button', { name: 'Review' }).click()
  const activate = page.getByRole('button', { name: 'Activate document' })
  await expect(activate).toBeEnabled()
  account.db.exec(
    "INSERT INTO users(id,username) VALUES('b','bob'); INSERT INTO memberships VALUES('owner','b'); DELETE FROM memberships WHERE user_id <> 'b'",
  )
  await activate.click()
  await expect(page.getByRole('alert')).toContainText('do not have access')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText(name)).toHaveCount(0)
  expect(account.db.get('SELECT state FROM documents')?.state).toBe('pending_review')
})
test.describe('Italian documents', () => {
  test.use({ locale: 'it-IT', viewport: { width: 320, height: 640 } })
  test('keyboard upload, error recovery and review at narrow width', async ({ page, account }) => {
    await start(page, account, true)
    await page.locator('[name=name]').fill('../bad')
    const upload = page.getByRole('button', { name: 'Carica', exact: true })
    await upload.press('Enter')
    await expect(page.getByRole('alert')).toContainText('nome valido')
    await page.locator('[name=name]').fill(name)
    await upload.press('Enter')
    await page.getByRole('button', { name: 'Verifica' }).press('Enter')
    await page.locator('summary').first().press('Enter')
    await expect(page.getByRole('dialog')).toContainText('Corsi & <Safety>')
    await page.getByRole('button', { name: 'Attiva documento' }).press('Enter')
    await expect(page.getByRole('row').filter({ hasText: name })).toContainText('Attivo')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  })
})

test('committed cleanup warning and unavailable inspection prevent a blind retry or activation', async ({
  page,
  account,
}) => {
  await start(page, account)
  await page.route(
    '**/api/admin/documents',
    async (route) => {
      const response = await route.fetch()
      await route.fulfill({ response, json: { ...(await response.json()), cleanupPending: true } })
    },
    { times: 1 },
  )
  await page.getByRole('button', { name: 'Upload' }).click()
  await expect(page.getByRole('alert')).toContainText('Do not upload it again')
  await expect(page.locator('[name=snapshot]')).toHaveValue('')
  await page.route('**/documents/*/report', (route) =>
    route.fulfill({ status: 404, json: { error: 'report_not_found' } }),
  )
  await page.getByRole('button', { name: 'Review' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('alert')).toContainText('No inspection report')
  await expect(dialog.getByRole('button', { name: 'Activate document' })).toBeDisabled()
  expect(account.db.all('SELECT state FROM documents')).toEqual([{ state: 'pending_review' }])
})

for (const it of [false, true]) {
  test.describe(it ? 'Accesso' : 'Access', () => {
    test.use({
      locale: it ? 'it-IT' : 'en-US',
      viewport: it ? { width: 320, height: 680 } : { width: 1080, height: 800 },
    })
    const access = it ? 'Accesso' : 'Access'
    const grant = it ? 'Concedi' : 'Grant'
    const revoke = it ? 'Revoca' : 'Revoke'
    const upload = it ? 'Carica' : 'Upload'
    const saved = it ? 'Modifiche salvate.' : 'Changes saved.'

    test('pending grants, overlapping membership, final revocation and blocked group deletion', async ({
      page,
      account,
    }) => {
      account.db.exec("INSERT INTO groups VALUES ('g-1','Team')")
      await start(page, account, it)
      const button = (name: string) => page.getByRole('button', { name, exact: true })
      await button(upload).click()
      await button(access).press('Enter')
      const dialog = page.getByRole('dialog')
      await expect(dialog).toContainText(it ? 'solo dopo' : 'only after')
      const subject = (label: string) =>
        dialog.getByRole('listitem').filter({ has: page.getByText(label, { exact: true }) })
      const change = async (label: string, action: string) => {
        const item = subject(label)
        await item.getByRole('button', { name: action, exact: true }).press('Enter')
        await expect(
          item.getByRole('button', { name: action === grant ? revoke : grant, exact: true }),
        ).toBeVisible()
        await expect(dialog.getByRole('status')).toHaveText(saved)
      }
      await change('alice', grant)
      await change('owner', grant)
      await change('Team', grant)
      await expect(subject('alice')).toContainText(
        it ? 'Tramite gruppi · owner' : 'Through groups · owner',
      )
      const id = String(account.db.get('SELECT id FROM documents')?.id)
      const runtime = async () =>
        (await page.request.get(`${account.origin}/api/documents/${id}`)).status()
      expect(await runtime()).toBe(404)
      await page.keyboard.press('Escape')
      await expect(button(access)).toBeFocused()
      await button(it ? 'Verifica' : 'Review').click()
      await button(it ? 'Attiva documento' : 'Activate document').click()
      await expect(dialog).toHaveCount(0)
      expect(await runtime()).toBe(200)
      await button(access).click()
      await expect(dialog).toContainText(it ? 'immediato' : 'immediately')
      await change('alice', revoke)
      expect(await runtime()).toBe(200)
      await change('owner', revoke)
      expect(await runtime()).toBe(404)
      await expect(subject('alice')).not.toContainText('owner')
      await page.keyboard.press('Escape')
      await page.getByRole('tab', { name: it ? 'Gruppi' : 'Groups' }).click()
      await button(it ? 'Azioni per Team' : 'Actions for Team').click()
      const remove = it ? 'Elimina gruppo' : 'Delete group'
      await page.getByRole('menuitem', { name: remove }).click()
      await button(remove).click()
      await expect(dialog.getByRole('alert')).toContainText(
        it ? 'Documenti → Accesso' : 'Documents → Access',
      )
      expect(account.db.all('SELECT group_id FROM document_grants')).toEqual([{ group_id: 'g-1' }])
    })

    test('losing ownership during grant editing clears subjects and denies the change', async ({
      page,
      account,
    }) => {
      await start(page, account, it)
      await page.getByRole('button', { name: upload, exact: true }).click()
      await page.getByRole('button', { name: access, exact: true }).click()
      const alice = page.getByRole('listitem').filter({ hasText: 'alice' })
      await expect(alice).toBeVisible()
      account.db.exec(
        "INSERT INTO users(id,username) VALUES('b','bob'); INSERT INTO memberships VALUES('owner','b'); DELETE FROM memberships WHERE user_id <> 'b'",
      )
      await alice.getByRole('button', { name: grant }).click()
      await expect(page.getByRole('alert')).toContainText(
        it ? 'Non hai accesso' : 'do not have access',
      )
      await expect(page.getByRole('dialog')).toHaveCount(0)
      expect(account.db.all('SELECT * FROM document_grants')).toEqual([])
    })
  })
}

test('access refresh follows activation and a group rename while keeping the same grant', async ({
  page,
  account,
}) => {
  account.db.exec("INSERT INTO groups VALUES ('g-1','Team')")
  await start(page, account)
  await page.getByRole('button', { name: 'Upload' }).click()
  await page.getByRole('button', { name: 'Access', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('listitem').filter({ hasText: 'Team' }).getByRole('button').click()
  await expect(dialog.getByRole('status')).toHaveText('Changes saved.')
  const id = account.db.get('SELECT id FROM documents')?.id
  const headers = { origin: account.origin }
  await page.request.patch(`${account.origin}${endpoint}/${id}`, {
    headers,
    data: { state: 'active' },
  })
  await page.request.patch(`${account.origin}/api/admin/groups/g-1`, {
    headers,
    data: { name: 'Renamed' },
  })
  await dialog.getByRole('button', { name: 'Refresh' }).click()
  await expect(dialog).toContainText('immediately')
  await dialog
    .getByRole('listitem')
    .filter({ hasText: 'Renamed' })
    .getByRole('button', { name: 'Revoke' })
    .click()
  await expect(dialog.getByRole('status')).toHaveText('Changes saved.')
  expect(account.db.all('SELECT * FROM document_grants')).toEqual([])
})
