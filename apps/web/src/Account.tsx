import {
  Anchor,
  Button,
  Loader,
  Paper,
  PasswordInput,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core'
import { type FormEvent, type ReactNode, useEffect, useState } from 'react'
import type en from '../locales/en/shell.json'
import { authenticate, type Identity } from './auth'

type Messages = typeof en
type State = 'checking' | 'anonymous' | 'expired' | 'network' | 'unavailable' | Identity

export function Account({ messages, children }: { messages: Messages; children: ReactNode }) {
  const [state, setState] = useState<State>('checking')
  const [signingOut, setSigningOut] = useState(false)
  const [logoutFailed, setLogoutFailed] = useState(false)
  const signedIn = typeof state === 'object'
  const checking = state === 'checking'

  useEffect(() => {
    if ((!checking && !signedIn) || signingOut) return
    let current: AbortController | undefined
    async function check() {
      current?.abort()
      const controller = new AbortController()
      current = controller
      const result = await authenticate('me', undefined, controller.signal)
      if (controller.signal.aborted) return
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
  }, [checking, signedIn, signingOut])

  async function logout() {
    setSigningOut(true)
    const result = await authenticate('logout')
    setSigningOut(false)
    setLogoutFailed(result.status !== 'anonymous')
    if (result.status === 'anonymous') setState('anonymous')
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
            {messages.checkingSession}
          </div>
        ) : signedIn ? (
          <Stack>
            <div>
              <Text c="dimmed" size="sm">
                {messages.signedIn}
              </Text>
              <Title order={1} dir="auto">
                {state.username}
              </Title>
            </div>
            {logoutFailed && (
              <Text role="alert" size="sm" c="var(--error-fg)">
                {messages.logoutFailed}
              </Text>
            )}
            <Button color="var(--action-primary)" radius="md" loading={signingOut} onClick={logout}>
              {messages.signOut}
            </Button>
          </Stack>
        ) : state === 'network' || state === 'unavailable' ? (
          <Stack>
            <Text role="alert">{messages[state]}</Text>
            <Button color="var(--action-primary)" onClick={() => setState('checking')}>
              {messages.retry}
            </Button>
          </Stack>
        ) : (
          <Login
            messages={messages}
            expired={state === 'expired'}
            onLogin={(user) => {
              setLogoutFailed(false)
              setState(user)
            }}
          />
        )}
        <div className="demo-link">
          <Anchor href="/?demo" c="var(--brand-primary)" fw={600} size="sm">
            {messages.demo} <span aria-hidden="true">→</span>
          </Anchor>
          <Text size="xs" c="dimmed">
            {messages.demoHint}
          </Text>
        </div>
      </Paper>
      {children}
    </main>
  )
}

function Login({
  messages,
  expired,
  onLogin,
}: {
  messages: Messages
  expired: boolean
  onLogin: (user: Identity) => void
}) {
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<'expired' | 'invalid' | 'network' | 'unavailable' | null>(
    expired ? 'expired' : null,
  )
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
        <Title order={1}>{messages.signIn}</Title>
        <TextInput
          name="username"
          label={messages.username}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          withAsterisk={false}
          radius="md"
        />
        <PasswordInput
          name="password"
          label={messages.password}
          autoComplete="current-password"
          required
          withAsterisk={false}
          radius="md"
          visible={visible}
          onVisibilityChange={setVisible}
          visibilityToggleFocusable
          visibilityToggleButtonProps={{
            'aria-label': visible ? messages.hidePassword : messages.showPassword,
          }}
        />
        {error && (
          <Text role="alert" size="sm" c="var(--error-fg)">
            {messages[error]}
          </Text>
        )}
        {seconds > 0 && (
          <Text role="alert" size="sm" c="var(--error-fg)">
            {messages.limited.replace('{seconds}', String(seconds))}
          </Text>
        )}
        <Button
          type="submit"
          radius="md"
          color="var(--action-primary)"
          loading={busy}
          disabled={!!until}
        >
          {messages.signIn}
        </Button>
      </Stack>
    </form>
  )
}
