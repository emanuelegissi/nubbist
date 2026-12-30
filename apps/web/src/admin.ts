import { adminGroups, adminUsers, type Directory } from '@nubbist/contracts/admin'
import type en from '../locales/en/admin.json'

export type Message = keyof typeof en
export type TranslateAdmin = (key: Message, values?: Record<string, string>) => string
export type AccessLoss = 'expired' | 'denied' | 'changed'
export type Mutation = { method: 'POST' | 'PATCH' | 'PUT' | 'DELETE'; path: string; body?: object }

const errors = [
  'username_taken',
  'group_name_taken',
  'group_not_empty',
  'protected_group',
  'last_active_owner',
  'user_not_found',
  'group_not_found',
  'invalid_request',
  'forbidden',
] as const

export function adminClient(
  actor: string,
  signal: AbortSignal,
  onAccessLost: (reason: AccessLoss) => void,
) {
  async function request(path: string, method = 'GET', body?: object) {
    const headers = new Headers({ 'X-Nubbist-User': encodeURIComponent(actor) })
    if (body) headers.set('Content-Type', 'application/json')
    const response = await fetch(`/api/admin/${path}`, {
      method,
      headers,
      body: JSON.stringify(body),
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    })
    if (response.ok) return response
    const code = (await response.json().catch(() => null))?.error
    if (!signal.aborted) {
      if (response.status === 401) onAccessLost('expired')
      else if (response.status === 403 && code !== 'forbidden') onAccessLost('denied')
      else if (code === 'account_changed') onAccessLost('changed')
    }
    throw new Error(errors.find((value) => value === code) ?? 'admin_failed')
  }

  return {
    async load(): Promise<Directory> {
      const [users, groups] = await Promise.all([request('users'), request('groups')])
      return {
        users: adminUsers.parse(await users.json()),
        ...adminGroups.parse(await groups.json()),
      }
    },
    async mutate({ path, method, body }: Mutation) {
      await request(path, method, body)
    },
  }
}

export function failure(error: unknown): Message {
  if (error instanceof TypeError || error instanceof DOMException) return 'network'
  return errors.find((value) => error instanceof Error && error.message === value) ?? 'admin_failed'
}
