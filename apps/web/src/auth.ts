import { preferences } from '@nubbist/contracts'
import type { Preferences } from '@nubbist/i18n'

export type Identity = { id: string; username: string; isOwner: boolean } & Preferences

export async function instanceDefaults() {
  try {
    const response = await fetch('/api/auth/defaults', {
      credentials: 'omit',
      signal: AbortSignal.timeout(5000),
    })
    if (response.ok) {
      const { language, locale } = await response.json()
      return {
        language: typeof language === 'string' ? language : null,
        locale: typeof locale === 'string' ? locale : null,
      }
    }
  } catch {
    // The bundled defaults still work when the instance is unavailable.
  }
}

type Result =
  | { status: 'authenticated'; user: Identity }
  | { status: 'limited'; until: number }
  | { status: 'anonymous' | 'network' | 'unavailable' }

function retryAt(value: string | null) {
  const now = Date.now()
  if (value && /^\d+$/.test(value)) return now + Number(value) * 1000
  const date = Date.parse(value ?? '')
  return Number.isFinite(date) ? date : now + 60_000
}

export async function authenticate(
  action: 'me' | 'login' | 'logout' | 'preferences',
  input?: FormData | { id: string; change: Partial<Preferences> },
  signal?: AbortSignal,
): Promise<Result> {
  try {
    const response = await send(action, input, signal)
    if (
      response.status === 401 ||
      response.status === 409 ||
      (action === 'logout' && response.status === 204)
    ) {
      return { status: 'anonymous' }
    }
    if (response.status === 429) {
      return { status: 'limited', until: retryAt(response.headers.get('Retry-After')) }
    }
    if (response.ok && action !== 'logout') {
      const user = await response.json()
      if (typeof user?.id === 'string' && typeof user.username === 'string') {
        return {
          status: 'authenticated',
          user: {
            id: user.id,
            username: user.username,
            isOwner: user.isOwner === true,
            language: preferences.shape.language.catch(null).parse(user.language),
            locale: preferences.shape.locale.catch(null).parse(user.locale),
          },
        }
      }
    }
    return { status: 'unavailable' }
  } catch (error) {
    return { status: error instanceof SyntaxError ? 'unavailable' : 'network' }
  }
}

type PasswordUpdate = { currentPassword: string; newPassword: string }

function send(
  action: string,
  input?: FormData | { id: string; change: Partial<Preferences> | PasswordUpdate },
  signal?: AbortSignal,
) {
  const timeout = AbortSignal.timeout(10_000)
  const headers = new Headers()
  if (input) headers.set('Content-Type', 'application/json')
  const body =
    input instanceof FormData
      ? { username: input.get('username'), password: input.get('password') }
      : input?.change
  if (input && !(input instanceof FormData))
    headers.set('X-Nubbist-User', encodeURIComponent(input.id))
  return fetch(`/api/auth/${action}`, {
    method: action === 'me' ? 'GET' : 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    headers,
    body: JSON.stringify(body),
  })
}

export async function changePassword(id: string, change: PasswordUpdate) {
  try {
    const response = await send('password', { id, change })
    if (response.status === 204) return 'passwordChanged'
    if (response.status === 401 || response.status === 409) return 'expired'
    if (response.status === 429) return retryAt(response.headers.get('Retry-After'))
    if (response.status === 413) return 'passwordInvalid'
    if (response.status === 400)
      return (await response.json()).error === 'incorrect_password'
        ? 'passwordWrong'
        : 'passwordInvalid'
    return 'unavailable'
  } catch {
    return 'network'
  }
}
