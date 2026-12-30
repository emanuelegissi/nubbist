import {
  Anchor,
  Button,
  Group,
  Loader,
  Modal,
  NativeSelect,
  Paper,
  PasswordInput,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core'
import {
  dateFormatter,
  formatNumber,
  type Language,
  languages,
  locales,
  type Preferences,
  resolvePreferences,
} from '@nubbist/i18n'
import { type FormEvent, lazy, Suspense, useCallback, useEffect, useState } from 'react'
import type { AccessLoss } from './admin'
import { authenticate, changePassword, type Identity, instanceDefaults } from './auth'
import { Languages, type Translate, useShell } from './i18n'
import { Password } from './Password'

const Administration = lazy(() => import('./Administration'))

type State =
  'passwordChanged' | 'checking' | 'anonymous' | 'expired' | 'network' | 'unavailable' | Identity

export function Account() {
  const [admin, setAdmin] = useState(() => new URLSearchParams(location.search).has('admin'))
  const [denied, setDenied] = useState(false)
  const [defaults, setDefaults] = useState<Awaited<ReturnType<typeof instanceDefaults>>>()
  const [guestLanguage, setGuestLanguage] = useState<Language>()
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(false)
  useEffect(() => {
    void instanceDefaults().then(setDefaults)
  }, [])
  const [state, setState] = useState<State>('checking')
  const [signingOut, setSigningOut] = useState(false)
  const [logoutFailed, setLogoutFailed] = useState(false)
  const signedIn = typeof state === 'object'
  const checking = state === 'checking'
  const { language, locale } = resolvePreferences(
    signedIn ? state : { language: guestLanguage },
    navigator.languages,
    defaults,
  )
  const t = useShell(language)

  const leaveAdmin = useCallback((reason: AccessLoss) => {
    window.history.replaceState(null, '', '/')
    setAdmin(false)
    setDenied(reason === 'denied')
    if (reason === 'expired') setState('expired')
    else if (reason === 'changed') setState('checking')
    else
      setState((current) =>
        typeof current === 'object' ? { ...current, isOwner: false } : current,
      )
  }, [])

  async function save(change: Partial<Preferences>) {
    if (!signedIn || saving) return
    setSaving(true)
    const result = await authenticate('preferences', { id: state.id, change })
    setSaving(false)
    setSaveError(false)
    if (result.status === 'authenticated') setState(result.user)
    else if (result.status === 'anonymous') setState('expired')
    else setSaveError(true)
  }

  useEffect(() => {
    if ((!checking && !signedIn) || signingOut || saving) return
    let current: AbortController | undefined
    async function check() {
      current?.abort()
      const controller = new AbortController()
      current = controller
      const result = await authenticate('me', undefined, controller.signal)
      if (controller.signal.aborted) return
      if (admin && result.status === 'authenticated' && !result.user.isOwner) {
        setState(result.user)
        leaveAdmin('denied')
        return
      }
      if (admin && signedIn && result.status === 'anonymous') return leaveAdmin('expired')
      if (result.status === 'authenticated') setState(result.user)
      else if (result.status === 'anonymous') setState(signedIn ? 'expired' : 'anonymous')
      else setState(result.status === 'network' ? 'network' : 'unavailable')
    }
    function refresh() {
      if (!document.hidden) void check()
    }
    if (checking) {
      void check()
      return () => current?.abort()
    }
    const timer = window.setInterval(refresh, 30_000)
    window.addEventListener('focus', refresh)
    window.addEventListener('pageshow', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      current?.abort()
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('pageshow', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [checking, signedIn, signingOut, saving, admin, leaveAdmin])

  async function logout() {
    setSigningOut(true)
    const result = await authenticate('logout')
    setSigningOut(false)
    setLogoutFailed(result.status !== 'anonymous')
    if (result.status === 'anonymous') {
      setDenied(false)
      setState('anonymous')
    }
  }

  if (admin && signedIn && state.isOwner) {
    return (
      <Suspense fallback={<main role="status">{t('loading')}</main>}>
        <Administration
          key={state.id}
          actor={state.id}
          language={language}
          locale={locale}
          onAccessLost={leaveAdmin}
        />
      </Suspense>
    )
  }

  return (
    <main className="account">
      <div className="wordmark">
        <img src="/favicon.svg" width="64" height="64" alt="" />
        Nubbist
      </div>
      <Paper className="account-panel" radius="lg">
        {checking ? (
          <div role="status">
            <Loader size="sm" color="var(--brand-primary)" />
            {t('checkingSession')}
          </div>
        ) : signedIn ? (
          <Stack>
            <div>
              <Text c="dimmed" size="sm">
                {t('signedIn')}
              </Text>
              <Title order={1} dir="auto">
                {state.username}
              </Title>
            </div>
            {state.isOwner ? (
              <Button
                component="a"
                href="/?admin"
                variant="light"
                color="var(--brand-primary)"
                radius="md"
              >
                {t('administration')}
              </Button>
            ) : (
              (denied || admin) && (
                <Text role="alert" size="sm" c="var(--error-fg)">
                  {t('adminDenied')}
                </Text>
              )
            )}
            <NativeSelect
              label={t('language')}
              value={state.language ?? ''}
              disabled={saving || signingOut}
              onChange={(event) =>
                save({
                  language: languages.find((value) => value === event.currentTarget.value) ?? null,
                })
              }
            >
              <option value="">{t('automatic')}</option>
              <option value="en" lang="en">
                English
              </option>
              <option value="it" lang="it">
                Italiano
              </option>
            </NativeSelect>
            <NativeSelect
              label={t('region')}
              value={state.locale ?? ''}
              disabled={saving || signingOut}
              onChange={(event) =>
                save({
                  locale: locales.find((value) => value === event.currentTarget.value) ?? null,
                })
              }
            >
              <option value="">{t('automatic')}</option>
              {locales.map((code) => (
                <option key={code} value={code}>
                  {t(code)}
                </option>
              ))}
            </NativeSelect>
            <Text size="sm" c="dimmed" aria-live="polite">
              {t('example')} ·{' '}
              <span lang={locale}>
                {formatNumber(1234.56, locale, 'decimal')} ·{' '}
                {dateFormatter(locale, 'UTC').format(Date.UTC(2026, 8, 24))}
              </span>
            </Text>
            {saveError && (
              <Text role="alert" size="sm" c="var(--error-fg)">
                {t('preferencesFailed')}
              </Text>
            )}
            {logoutFailed && (
              <Text role="alert" size="sm" c="var(--error-fg)">
                {t('logoutFailed')}
              </Text>
            )}
            <ChangePassword
              key={state.id}
              user={state}
              t={t}
              disabled={saving || signingOut}
              setSaving={setSaving}
              onEnd={(result) => {
                setDenied(false)
                setState(result)
              }}
            />
            <Button
              color="var(--action-primary)"
              radius="md"
              disabled={saving}
              loading={signingOut}
              onClick={logout}
            >
              {t('signOut')}
            </Button>
          </Stack>
        ) : state === 'network' || state === 'unavailable' ? (
          <Stack>
            <Text role="alert">{t(state)}</Text>
            <Button color="var(--action-primary)" onClick={() => setState('checking')}>
              {t('retry')}
            </Button>
          </Stack>
        ) : (
          <Login
            t={t}
            expired={state === 'expired'}
            changed={state === 'passwordChanged'}
            onLogin={(user) => {
              setSaveError(false)
              setLogoutFailed(false)
              setState(user)
            }}
          />
        )}
        <div className="demo-link">
          <Anchor href="/?demo" c="var(--brand-primary)" fw={600} size="sm">
            {t('demo')} <span aria-hidden="true">→</span>
          </Anchor>
          <Text size="xs" c="dimmed">
            {t('demoHint')}
          </Text>
        </div>
      </Paper>
      {!signedIn && (
        <Languages language={language} label={t('language')} onChange={setGuestLanguage} />
      )}
    </main>
  )
}

function Login({
  t,
  expired,
  changed,
  onLogin,
}: {
  t: Translate
  expired: boolean
  changed: boolean
  onLogin: (user: Identity) => void
}) {
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<'expired' | 'invalid' | 'network' | 'unavailable' | null>(
    expired ? 'expired' : null,
  )
  const { until, setUntil, seconds } = useRetryTimer()

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || until) return
    setBusy(true)
    setVisible(false)
    setError(null)
    const result = await authenticate('login', new FormData(event.currentTarget))
    setBusy(false)
    if (result.status === 'authenticated') onLogin(result.user)
    else if (result.status === 'limited') setUntil(result.until)
    else setError(result.status === 'anonymous' ? 'invalid' : result.status)
  }

  return (
    <form method="post" onSubmit={submit}>
      <Stack gap="md">
        <Title order={1}>{t('signIn')}</Title>
        {changed && !error && !seconds && (
          <Text role="status" size="sm">
            {t('passwordChanged')}
          </Text>
        )}
        <TextInput
          name="username"
          label={t('username')}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          withAsterisk={false}
          radius="md"
        />
        <PasswordInput
          name="password"
          label={t('password')}
          autoComplete="current-password"
          required
          withAsterisk={false}
          radius="md"
          visible={visible}
          onVisibilityChange={setVisible}
          visibilityToggleFocusable
          visibilityToggleButtonProps={{
            'aria-label': visible ? t('hidePassword') : t('showPassword'),
          }}
        />
        {error && (
          <Text role="alert" size="sm" c="var(--error-fg)">
            {t(error)}
          </Text>
        )}
        {seconds > 0 && (
          <Text role="alert" size="sm" c="var(--error-fg)">
            {t('limited', { seconds })}
          </Text>
        )}
        <Button
          type="submit"
          radius="md"
          color="var(--action-primary)"
          loading={busy}
          disabled={!!until}
        >
          {t('signIn')}
        </Button>
      </Stack>
    </form>
  )
}

function useRetryTimer() {
  const [until, setUntil] = useState(0)
  const [seconds, setSeconds] = useState(0)

  useEffect(() => {
    if (!until) return
    function update() {
      const left = Math.max(0, Math.ceil((until - Date.now()) / 1000))
      setSeconds(left)
      if (!left) setUntil(0)
    }
    update()
    const timer = window.setInterval(update, 1000)
    return () => window.clearInterval(timer)
  }, [until])

  return { until, setUntil, seconds }
}

function ChangePassword({
  user,
  t,
  disabled,
  setSaving,
  onEnd,
}: {
  user: Identity
  t: Translate
  disabled: boolean
  setSaving: (saving: boolean) => void
  onEnd: (result: 'expired' | 'passwordChanged') => void
}) {
  const [opened, setOpened] = useState(false)
  const [error, setError] = useState<Parameters<Translate>[0]>()
  const { until, setUntil, seconds } = useRetryTimer()

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (disabled || until) return
    const form = new FormData(event.currentTarget)
    const currentPassword = String(form.get('currentPassword') ?? '')
    const newPassword = String(form.get('newPassword') ?? '')
    if (newPassword !== form.get('confirm')) return setError('passwordMismatch')
    setError(undefined)
    setSaving(true)
    const result = await changePassword(user.id, { currentPassword, newPassword })
    setSaving(false)
    if (result === 'passwordChanged' || result === 'expired') onEnd(result)
    else if (typeof result === 'number') setUntil(result)
    else setError(result)
  }

  return (
    <>
      <Button
        variant="default"
        radius="md"
        disabled={disabled}
        onClick={() => {
          setError(undefined)
          setOpened(true)
        }}
      >
        {t('changePassword')}
      </Button>
      <Modal
        opened={opened}
        onClose={() => {
          if (!disabled) setOpened(false)
        }}
        title={t('changePassword')}
        centered
        size="sm"
        withCloseButton={false}
      >
        <form method="post" onSubmit={submit}>
          <Stack gap="sm">
            <input type="hidden" name="username" autoComplete="username" value={user.username} />
            <Password current name="currentPassword" label={t('currentPassword')} t={t} />
            <Password name="newPassword" label={t('newPassword')} t={t} />
            <Password name="confirm" label={t('confirmPassword')} t={t} />
            <Text size="sm">{t('passwordWarning')}</Text>
            {error && (
              <Text size="sm" role="alert" c="var(--error-fg)">
                {t(error)}
              </Text>
            )}
            {seconds > 0 && (
              <Text size="sm" role="alert" c="var(--error-fg)">
                {t('limited', { seconds })}
              </Text>
            )}
            <Group justify="flex-end">
              <Button variant="default" disabled={disabled} onClick={() => setOpened(false)}>
                {t('cancel')}
              </Button>
              <Button
                color="var(--action-primary)"
                type="submit"
                loading={disabled}
                disabled={!!until}
              >
                {t('changePassword')}
              </Button>
            </Group>
          </Stack>
        </form>
      </Modal>
    </>
  )
}
