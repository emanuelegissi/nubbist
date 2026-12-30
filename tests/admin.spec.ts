import { expect, type Page } from '@playwright/test'
import { accountTest as test } from './account.js'

async function login(page: Page, origin: string, password: string, username = 'alice') {
  await page.goto(origin)
  await page.locator('[name=username]').fill(username)
  const field = page.locator('[name=password]')
  await field.fill(password)
  await field.press('Enter')
  await expect(page.getByRole('heading', { name: username, exact: true })).toBeVisible()
}

async function openAdmin(page: Page, account: { origin: string; password: string }) {
  await login(page, account.origin, account.password)
  await page.getByRole('link', { name: 'Administration' }).click()
}

async function action(page: Page, target: string, label: string) {
  await page.getByRole('button', { name: `Actions for ${target}`, exact: true }).click()
  await page.getByRole('menuitem', { name: label, exact: true }).click()
}

async function confirm(page: Page, label: string) {
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: label, exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Changes saved.')).toBeVisible()
}

async function createBob(page: Page, password: string) {
  await page.getByRole('button', { name: 'Create user' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Username').fill('bob')
  await dialog.getByLabel('New password', { exact: true }).fill(password)
  await dialog.getByLabel('Confirm password').fill(password)
  await confirm(page, 'Create user')
}

async function refreshIdentity(page: Page) {
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
}

test('owners create, rename, deactivate and reactivate accounts, reset passwords and revoke sessions', async ({
  page,
  account,
  browser,
}) => {
  await openAdmin(page, account)
  const password = crypto.randomUUID()
  await createBob(page, password)
  const search = page.getByRole('searchbox')
  await search.fill('nobody')
  await expect(page.getByText('No usernames match your search.')).toBeVisible()
  await search.fill('BOB')
  await expect(page.getByText('alice')).toHaveCount(0)
  await search.clear()
  await action(page, 'bob', 'Rename user')
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Username').fill('alice')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog.getByRole('alert')).toContainText('already in use')
  await dialog.getByLabel('Username').fill('robert')
  await confirm(page, 'Save')
  const other = await browser.newPage()
  try {
    await login(other, account.origin, password, 'robert')
    await expect(other.getByRole('link', { name: 'Administration' })).toHaveCount(0)
    await other.goto(`${account.origin}/?admin`)
    await expect(other.getByRole('alert')).toContainText('do not have access')
    await action(page, 'robert', 'Deactivate user')
    await confirm(page, 'Deactivate user')
    await expect(page.getByText('Inactive')).toBeVisible()
    await refreshIdentity(other)
    await expect(other.getByRole('heading')).toHaveText('Sign in')
    await action(page, 'robert', 'Activate user')
    await confirm(page, 'Activate user')
    await login(other, account.origin, password, 'robert')
    await action(page, 'robert', 'Reset password')
    const replacement = crypto.randomUUID()
    await dialog.locator('[name=password]').fill(replacement)
    await dialog.locator('[name=confirm]').fill(password)
    await dialog.getByRole('button', { name: 'Reset password' }).click()
    await expect(dialog.getByRole('alert')).toContainText('do not match')
    await dialog.locator('[name=confirm]').fill(replacement)
    await confirm(page, 'Reset password')
    await refreshIdentity(other)
    await expect(other.getByRole('heading')).toHaveText('Sign in')
    await login(other, account.origin, replacement, 'robert')
    await action(page, 'robert', 'Revoke all sessions')
    await confirm(page, 'Revoke all sessions')
    await refreshIdentity(other)
    await expect(other.getByRole('heading')).toHaveText('Sign in')
  } finally {
    await other.close()
  }
})

test('manage a group from both tabs and protect the owner and last active member', async ({
  page,
  account,
}) => {
  await openAdmin(page, account)
  await page.getByRole('button', { name: 'Actions for alice' }).click()
  await expect(page.getByRole('menuitem', { name: 'Deactivate user' })).toBeDisabled()
  await expect(page.getByText(/At least one owner/)).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('tab', { name: 'Groups' }).click()
  await expect(page.getByText('Protected')).toBeVisible()
  await page.getByRole('button', { name: 'Actions for owner' }).click()
  await expect(page.getByRole('menuitem')).toHaveCount(1)
  await page.getByRole('menuitem', { name: 'Manage members' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('button', { name: 'Remove' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Create group' }).click()
  await dialog.getByLabel('Group name').fill('staff')
  await confirm(page, 'Create group')
  await action(page, 'staff', 'Rename group')
  await dialog.getByLabel('Group name').fill('team')
  await confirm(page, 'Save')
  await action(page, 'team', 'Manage members')
  await dialog.getByRole('button', { name: 'Add' }).click()
  await confirm(page, 'Add member')
  await page.getByRole('button', { name: 'Actions for team' }).click()
  await expect(page.getByRole('menuitem', { name: 'Delete group' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await page.getByRole('tab', { name: 'Users' }).click()
  await expect(page.getByRole('row', { name: /alice/ })).toContainText('team')
  await action(page, 'alice', 'Edit groups')
  await dialog.getByRole('listitem').filter({ hasText: 'team' }).getByRole('button').click()
  await confirm(page, 'Remove member')
  await page.getByRole('tab', { name: 'Groups' }).click()
  await action(page, 'team', 'Delete group')
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await confirm(page, 'Delete group')
  await expect(page.getByText('team')).toHaveCount(0)
})

test('an active session gains and loses administration while a password dialog is open', async ({
  page,
  account,
  browser,
}) => {
  await openAdmin(page, account)
  await createBob(page, account.password)
  const other = await browser.newPage()
  try {
    await login(other, account.origin, account.password, 'bob')
    await action(page, 'bob', 'Edit groups')
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: 'Add' }).click()
    await expect(dialog).toContainText('full administration access')
    await confirm(page, 'Add member')
    await refreshIdentity(other)
    await other.getByRole('link', { name: 'Administration' }).click()
    await action(other, 'alice', 'Reset password')
    const field = other.getByRole('dialog').locator('[name=password]')
    await field.fill(crypto.randomUUID())
    const input = await field.elementHandle()
    await action(page, 'bob', 'Edit groups')
    await dialog.getByRole('button', { name: 'Remove' }).click()
    await confirm(page, 'Remove member')
    await refreshIdentity(other)
    await expect(other.getByRole('alert')).toContainText('do not have access')
    await expect(other.getByRole('table')).toHaveCount(0)
    await expect(other.getByRole('dialog')).toHaveCount(0)
    expect(await input?.inputValue()).toBe('')
  } finally {
    await other.close()
  }
})

test('retry a failed list and clear the directory on session expiry', async ({ page, account }) => {
  await page.route('**/api/admin/groups', (route) => route.abort(), { times: 1 })
  await openAdmin(page, account)
  await expect(page.getByRole('alert')).toContainText('Could not reach')
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('table')).toBeVisible()
  account.db.exec('DELETE FROM sessions')
  await page.getByRole('button', { name: 'Refresh' }).click()
  await expect(page.getByRole('heading')).toHaveText('Sign in')
  await expect(page.getByRole('table')).toHaveCount(0)
})

test.describe('Italian administration', () => {
  test.use({ locale: 'it-IT', viewport: { width: 320, height: 640 } })
  test('keyboard dialogs and tabs on a narrow screen', async ({ page, account }) => {
    await login(page, account.origin, account.password)
    await page.getByRole('link', { name: 'Amministrazione' }).press('Enter')
    await expect(page.getByRole('searchbox', { name: 'Cerca per nome utente' })).toBeVisible()
    await page.getByRole('tab', { name: 'Utenti' }).press('ArrowRight')
    const create = page.getByRole('button', { name: 'Crea gruppo' })
    await create.press('Enter')
    const field = page.getByLabel('Nome del gruppo')
    await expect(field).toBeFocused()
    await field.press('Escape')
    await expect(create).toBeFocused()
    await create.press('Enter')
    await field.fill('Formazione')
    await field.press('Enter')
    await expect(page.getByRole('button', { name: 'Azioni per Formazione' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  })
})
