import {
  adminDocuments,
  adminGroups,
  adminUsers,
  type Directory,
  documentGrants,
  inspectionReport,
  uploadedDocument,
} from '@nubbist/contracts/admin'
import type en from '../locales/en/admin.json'

export type Message = keyof typeof en
export type TranslateAdmin = (key: Message, values?: Record<string, string>) => string
export type AccessLoss = 'expired' | 'denied' | 'changed'
export type Mutation = { method: 'POST' | 'PATCH' | 'PUT' | 'DELETE'; path: string; body?: object }

const errors = [
  'username_taken',
  'group_name_taken',
  'group_not_empty',
  'group_has_grants',
  'protected_group',
  'last_active_owner',
  'user_not_found',
  'group_not_found',
  'invalid_request',
  'forbidden',
  'invalid_document_name',
  'snapshot_empty',
  'snapshot_too_large',
  'snapshot_invalid',
  'snapshot_integrity_failed',
  'snapshot_foreign_key_failed',
  'reserved_name',
  'incompatible_schema',
  'document_not_found',
  'report_not_found',
  'incomplete_registration',
  'document_unavailable',
  'cleanupFailed',
] as const

export function adminClient(
  actor: string,
  signal: AbortSignal,
  onAccessLost: (reason: AccessLoss) => void,
) {
  async function request(
    path: string,
    method = 'GET',
    body?: object,
    upload?: { name: string; file: File },
  ) {
    const headers = new Headers({ 'X-Nubbist-User': encodeURIComponent(actor) })
    if (upload) {
      headers.set('Content-Type', 'application/octet-stream')
      headers.set('X-Nubbist-Document-Name', encodeURIComponent(upload.name))
    } else if (body) headers.set('Content-Type', 'application/json')
    const response = await fetch(`/api/admin/${path}`, {
      method,
      headers,
      body: upload?.file ?? JSON.stringify(body),
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(upload ? 300_000 : 15_000)]),
    })
    if (response.ok) return response
    const result = await response.json().catch(() => null)
    const code = result?.error
    if (!signal.aborted) {
      if (response.status === 401) onAccessLost('expired')
      else if (response.status === 403 && code !== 'forbidden') onAccessLost('denied')
      else if (code === 'account_changed') onAccessLost('changed')
    }
    if (result?.cleanupPending) throw new Error('cleanupFailed')
    throw new Error(errors.find((value) => value === code) ?? 'admin_failed')
  }

  return {
    async documents() {
      return adminDocuments.parse(await (await request('documents')).json())
    },
    async grants(id: string) {
      return documentGrants.parse(await (await request(`documents/${id}/grants`)).json())
    },
    async report(id: string) {
      return inspectionReport.parse(await (await request(`documents/${id}/report`)).json())
    },
    async upload(name: string, file: File) {
      const response = await request('documents', 'POST', undefined, { name, file })
      return uploadedDocument.parse(await response.json())
    },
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
