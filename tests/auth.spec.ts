import { expect, test } from '@playwright/test'
import { accountTest } from './account.js'

test('startup waits for identity and keeps the demo separate', async ({ page }) => {
  let release!: () => void
  const promise = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/auth/me', async (route) => {
    await promise
    await route.fulfill({ status: 401 })
  })
  await page.goto('/')
  await expect(page.getByRole('status')).toContainText('Checking your session')
  await expect(page.locator('form')).toHaveCount(0)
  release()
  await expect(page.getByRole('heading')).toHaveText('Sign in')
  await expect(page.locator('iframe')).toHaveCount(0)
  await page.getByRole('link', { name: 'Open the demo' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Training courses')
  await page.getByRole('link', { name: 'Back to Nubbist' }).click()
  await expect(page.getByRole('heading')).toHaveText('Sign in')
})

test.describe('Italian login', () => {
  test.use({ locale: 'it-IT', viewport: { width: 320, height: 640 } })
  test('localized labels, password toggle, keyboard submission and connection errors', async ({
    page,
  }) => {
    await page.route('**/api/auth/login', (route) => route.abort())
    await page.goto('/')
    await expect(page.getByRole('heading')).toHaveText('Accedi')
    await expect(page.locator('html')).toHaveAttribute('lang', 'it')
    const user = page.getByLabel('Nome utente')
    const password = page.getByLabel('Password', { exact: true })
    await expect(user).toHaveAttribute('autocomplete', 'username')
    await expect(password).toHaveAttribute('autocomplete', 'current-password')
    await user.fill('alice')
    await password.fill('example')
    await page.getByRole('button', { name: 'Mostra password' }).click()
    await expect(password).toHaveAttribute('type', 'text')
    await page.getByRole('button', { name: 'Nascondi password' }).click()
    await expect(password).toHaveAttribute('type', 'password')
    await password.press('Enter')
    await expect(page.getByRole('alert')).toContainText('Impossibile raggiungere il server')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    await page.getByRole('button', { name: 'English' }).click()
    await expect(page.getByRole('alert')).toContainText('Could not reach the server')
  })
})

test('login respects Retry-After before allowing another attempt', async ({ page }) => {
  await page.clock.install()
  await page.route('**/api/auth/login', (route) =>
    route.fulfill({ status: 429, headers: { 'Retry-After': '12' } }),
  )
  await page.goto('/')
  await page.getByLabel('Username').fill('alice')
  await page.getByLabel('Password', { exact: true }).fill('example')
  const submit = page.getByRole('button', { name: 'Sign in' })
  await submit.click()
  await expect(page.getByRole('alert')).toContainText('Too many attempts')
  await expect(submit).toBeDisabled()
  await page.clock.fastForward(8000)
  await expect(submit).toBeDisabled()
  await page.clock.fastForward(5000)
  await expect(submit).toBeEnabled()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('a failed startup check can be retried without assuming a signed-out user', async ({
  page,
}) => {
  await page.route('**/api/auth/me', (route) => route.abort(), { times: 1 })
  await page.goto('/')
  await expect(page.getByRole('alert')).toContainText('Could not reach the server')
  await expect(page.locator('form')).toHaveCount(0)
  await page.getByRole('button', { name: 'Check again' }).click()
  await expect(page.getByRole('heading')).toHaveText('Sign in')
})

test.describe('instance language', () => {
  test.use({ locale: 'fr-FR' })
  test('an unsupported browser uses the instance language before login', async ({ page }) => {
    await page.route('**/api/auth/defaults', (route) =>
      route.fulfill({ json: { language: 'it', locale: 'en-US' } }),
    )
    await page.goto('/')
    await expect(page.getByRole('heading')).toHaveText('Accedi')
    await page.getByRole('button', { name: 'English' }).click()
    await expect(page.getByRole('heading')).toHaveText('Sign in')
  })
})

accountTest(
  'real login, refresh, logout, expiry and revocation',
  async ({ page, account: { origin, password, db } }) => {
    await page.clock.install()
    await page.goto(origin)
    const heading = page.getByRole('heading')
    async function signIn(secret: string) {
      await page.getByLabel('Username').fill('alice')
      const field = page.getByLabel('Password', { exact: true })
      await field.fill(secret)
      await field.press('Enter')
    }
    await signIn('wrong')
    await expect(page.getByRole('alert')).toHaveText('Incorrect username or password.')
    await signIn(password)
    await expect(heading).toHaveText('alice')
    expect(
      await page.evaluate(() => [document.cookie, localStorage.length, sessionStorage.length]),
    ).toEqual(['', 0, 0])
    await page.reload()
    await expect(heading).toHaveText('alice')
    await page.route('**/api/auth/logout', (route) => route.abort(), { times: 1 })
    await page.getByRole('button', { name: 'Sign out' }).click()
    await expect(page.getByRole('alert')).toContainText('Sign-out failed')
    await expect(heading).toHaveText('alice')
    await page.getByRole('button', { name: 'Sign out' }).click()
    await expect(heading).toHaveText('Sign in')
    expect(db.get('SELECT 1 FROM sessions')).toBeUndefined()
    await signIn(password)
    await expect(heading).toHaveText('alice')
    db.exec('UPDATE sessions SET expires_at = 0')
    await page.clock.fastForward(31_000)
    await expect(heading).toHaveText('Sign in')
    await expect(page.getByRole('alert')).toContainText('session has ended')
    await signIn(password)
    await expect(heading).toHaveText('alice')
    db.exec('DELETE FROM sessions')
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(heading).toHaveText('Sign in')
  },
)

accountTest(
  'language and regional format persist independently without changing the demo',
  async ({ page, account: { origin, password } }) => {
    await page.goto(origin)
    await page.getByLabel('Username').fill('alice')
    await page.getByLabel('Password', { exact: true }).fill(password)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await page.getByLabel('Regional format').selectOption('it-IT')
    await expect(page.getByText('Example ·')).toContainText('1.234,56')
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await page.getByLabel('Language').selectOption('it')
    await expect(page.locator('html')).toHaveAttribute('lang', 'it')
    await page.getByLabel('Formato regionale').selectOption('en-US')
    await expect(page.getByText('Esempio ·')).toContainText('1,234.56')
    await page.reload()
    await expect(page.getByLabel('Lingua')).toHaveValue('it')
    await expect(page.getByLabel('Formato regionale')).toHaveValue('en-US')
    await page.getByRole('link', { name: 'Apri la demo' }).click()
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Training courses')
    await page.getByRole('link', { name: 'Back to Nubbist' }).click()
    await page.getByLabel('Lingua').selectOption('')
    await expect(page.getByLabel('Regional format')).toHaveValue('en-US')
    await page.getByLabel('Regional format').selectOption('')
    await expect(page.getByLabel('Regional format')).toHaveValue('')
    await page.getByLabel('Language').selectOption('it')
    await page.getByRole('button', { name: 'Esci' }).click()
    await expect(page.getByRole('heading')).toHaveText('Sign in')
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  },
)

accountTest(
  'change password in English and Italian, clear secrets and return to sign-in',
  async ({ page, account: { origin, password, db } }) => {
    await page.goto(origin)
    async function login(secret: string) {
      await page.locator('[name=username]').fill('alice')
      await page.locator('[name=password]').fill(secret)
      await page.locator('[name=password]').press('Enter')
    }
    await login(password)
    const dialog = page.getByRole('dialog')
    await page.getByRole('button', { name: 'Change password' }).click()
    const current = dialog.getByLabel('Current password', { exact: true })
    await expect(current).toHaveAttribute('autocomplete', 'current-password')
    await current.fill(password)
    await dialog.getByLabel('New password', { exact: true }).fill('temporary')
    await dialog.getByLabel('Confirm new password').fill('different')
    await dialog.getByRole('button', { name: 'Change password' }).click()
    await expect(dialog.getByRole('alert')).toContainText('do not match')
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await page.getByLabel('Language').selectOption('it')
    await page.getByRole('button', { name: 'Cambia password' }).click()
    for (const field of ['currentPassword', 'newPassword', 'confirm']) {
      await expect(dialog.locator(`[name=${field}]`)).toHaveValue('')
    }
    const replacement = crypto.randomUUID()
    const old = dialog.getByLabel('Password attuale', { exact: true })
    await old.fill('incorrect')
    await dialog.getByLabel('Nuova password', { exact: true }).fill(replacement)
    const confirm = dialog.getByLabel('Conferma nuova password')
    await confirm.fill(replacement)
    await confirm.press('Enter')
    await expect(dialog.getByRole('alert')).toContainText('non è corretta')
    await old.fill(password)
    await confirm.press('Enter')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sign in')
    await expect(page.getByRole('status')).toContainText('Password changed')
    expect(db.all('SELECT 1 FROM sessions')).toEqual([])
    await login(replacement)
    await expect(page.getByRole('heading')).toHaveText('alice')
    await expect(page.getByRole('button', { name: 'Cambia password' })).toBeVisible()
  },
)
