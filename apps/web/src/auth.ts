export type Identity = { id: string; username: string }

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
  action: 'me' | 'login' | 'logout',
  form?: FormData,
  signal?: AbortSignal,
): Promise<Result> {
  const timeout = AbortSignal.timeout(10_000)
  try {
    const response = await fetch(`/api/auth/${action}`, {
      method: action === 'me' ? 'GET' : 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      headers: form ? { 'Content-Type': 'application/json' } : undefined,
      body: form
        ? JSON.stringify({ username: form.get('username'), password: form.get('password') })
        : undefined,
    })
    if (response.status === 401 || (action === 'logout' && response.status === 204)) {
      return { status: 'anonymous' }
    }
    if (response.status === 429) {
      return { status: 'limited', until: retryAt(response.headers.get('Retry-After')) }
    }
    if (response.ok && action !== 'logout') {
      const user = await response.json()
      if (typeof user?.id === 'string' && typeof user.username === 'string') {
        return { status: 'authenticated', user: { id: user.id, username: user.username } }
      }
    }
    return { status: 'unavailable' }
  } catch (error) {
    return { status: error instanceof SyntaxError ? 'unavailable' : 'network' }
  }
}
