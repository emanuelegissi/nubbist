import { Button, Group, Modal, Stack, Text } from '@mantine/core'
import type { AdminDocument } from '@nubbist/contracts/admin'
import { useCallback, useEffect, useState } from 'react'
import {
  type adminClient,
  failure,
  type Message,
  type Mutation,
  type TranslateAdmin,
} from './admin'

type Client = ReturnType<typeof adminClient>

async function admission(client: Client, id: string) {
  const [directory, grants, documents] = await Promise.all([
    client.load(),
    client.grants(id),
    client.documents(),
  ])
  const document = documents.find((row) => row.id === id)
  if (!document) throw new Error('document_not_found')
  const users = new Set<string>()
  const groups = new Set<string>()
  for (const grant of grants) {
    if (grant.userId !== null) users.add(grant.userId)
    else groups.add(grant.groupId)
  }
  const names = new Map(directory.groups.map((g) => [g.id, g.name]))
  const inherited = new Map<string, string[]>()
  for (const { userId, groupId } of directory.memberships) {
    if (!groups.has(groupId)) continue
    const list = inherited.get(userId) ?? []
    list.push(names.get(groupId) ?? groupId)
    inherited.set(userId, list)
  }
  return { directory, users, groups, inherited, document }
}

export function Admission({
  client,
  row,
  t,
  close,
}: {
  client: Client
  row: AdminDocument
  t: TranslateAdmin
  close: () => void
}) {
  const [data, setData] = useState<Awaited<ReturnType<typeof admission>>>()
  const [error, setError] = useState<Message>()
  const [busy, setBusy] = useState<'loading' | 'saving'>()
  const [saved, setSaved] = useState(false)
  const update = useCallback(
    async (mutation?: Mutation) => {
      setError(undefined)
      setSaved(false)
      setBusy(mutation ? 'saving' : 'loading')
      try {
        if (mutation) await client.mutate(mutation)
        setData(await admission(client, row.id))
        setSaved(!!mutation)
      } catch (reason) {
        setData(undefined)
        setError(failure(reason))
      } finally {
        setBusy(undefined)
      }
    },
    [row.id, client],
  )
  useEffect(() => {
    void update()
  }, [update])

  const saving = busy === 'saving'
  return (
    <Modal
      opened
      title={t('access')}
      onClose={() => {
        if (!saving) close()
      }}
      closeButtonProps={{ 'aria-label': t('close'), disabled: saving }}
    >
      <Stack gap="xs" className="admin-dialog">
        <div>
          <Text fw={600}>{data?.document.name ?? row.name}</Text>
          <Text size="xs">{row.id}</Text>
        </div>
        {data && (
          <Text size="sm">
            {t(data.document.state === 'active' ? 'activeAccess' : 'pendingAccess')}
          </Text>
        )}
        <Text size="sm">{t('accessHint')}</Text>
        {data && (
          <div className="member-list" aria-busy={!!busy}>
            {(['users', 'groups'] as const).map((kind) => (
              <section key={kind}>
                <Text fw={600} size="sm" mt="xs">
                  {t(kind === 'users' ? 'directAccess' : 'groups')}
                </Text>
                <ul className="grant-list" aria-label={t(kind)}>
                  {data.directory[kind].map((subject) => {
                    const description = `access-${kind}-${encodeURIComponent(subject.id)}`
                    const granted = data[kind].has(subject.id)
                    const via = kind === 'users' ? data.inherited.get(subject.id) : undefined
                    return (
                      <li key={subject.id}>
                        <div id={description}>
                          <Text size="sm">
                            {'username' in subject ? subject.username : subject.name}
                          </Text>
                          {'active' in subject && !subject.active && (
                            <Text size="xs">{t('inactive')}</Text>
                          )}
                          {granted && (
                            <Text size="xs" fw={600}>
                              {t('granted')}
                            </Text>
                          )}
                          {via && (
                            <Text size="xs">{t('viaGroups', { names: via.join(', ') })}</Text>
                          )}
                        </div>
                        <Button
                          size="compact-sm"
                          variant="subtle"
                          color={granted ? 'var(--error-fg)' : 'var(--brand-primary)'}
                          aria-disabled={!!busy}
                          aria-describedby={description}
                          onClick={() => {
                            if (!busy)
                              void update({
                                method: granted ? 'DELETE' : 'PUT',
                                path: `documents/${row.id}/grants/${kind}/${encodeURIComponent(subject.id)}`,
                              })
                          }}
                        >
                          {t(granted ? 'revokeAccess' : 'grantAccess')}
                        </Button>
                      </li>
                    )
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}
        {error && (
          <Text role="alert" c="var(--error-fg)">
            {t(error)}
          </Text>
        )}
        {(busy || saved) && (
          <Text role="status" size="sm">
            {t(busy ? 'loadingAccess' : 'saved')}
          </Text>
        )}
        <Group justify="flex-end">
          <Button variant="default" disabled={!!busy} onClick={() => update()}>
            {t('refresh')}
          </Button>
          <Button disabled={saving} onClick={close}>
            {t('close')}
          </Button>
        </Group>
      </Stack>
    </Modal>
  )
}
