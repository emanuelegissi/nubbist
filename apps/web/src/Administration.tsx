import {
  Badge,
  Button,
  Group,
  Menu,
  Paper,
  Table,
  Tabs,
  Text,
  TextInput,
  Title,
} from '@mantine/core'
import type { Directory } from '@nubbist/contracts/admin'
import type { Language, Locale } from '@nubbist/i18n'
import { createCatalog } from '@nubbist/i18n/messages'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import en from '../locales/en/admin.json'
import it from '../locales/it/admin.json'
import { AdminDialog, type Edit } from './AdminDialog'
import {
  type AccessLoss,
  adminClient,
  failure,
  type Message,
  type Mutation,
  type TranslateAdmin,
} from './admin'
import { Documents } from './Documents'
import './admin.css'

const i18n = createCatalog('admin', en, it)

export default function Administration({
  actor,
  language,
  locale,
  onAccessLost,
}: {
  actor: string
  language: Language
  locale: Locale
  onAccessLost: (reason: AccessLoss) => void
}) {
  const { t: translate } = useTranslation('admin', { i18n, lng: language })
  const t: TranslateAdmin = (key, values) => translate(key, values ?? {})
  const [uploading, setUploading] = useState(false)
  const [tab, setTab] = useState('users')
  const [search, setSearch] = useState('')
  const [data, setData] = useState<Directory>()
  const [error, setError] = useState<Message>()
  const [saved, setSaved] = useState(false)
  const [edit, setEdit] = useState<Edit>()
  const [loading, setLoading] = useState(true)
  const focus = useRef<HTMLElement | null>(null)
  const createButton = useRef<HTMLButtonElement>(null)
  const [controller, reload] = useState(() => new AbortController())
  const client = useMemo(
    () => adminClient(actor, controller.signal, onAccessLost),
    [actor, controller, onAccessLost],
  )
  const usersTab = tab === 'users'

  useEffect(() => {
    setLoading(true)
    setError(undefined)
    client
      .load()
      .then((result) => {
        if (!controller.signal.aborted) setData(result)
      })
      .catch((reason) => {
        if (controller.signal.aborted) return
        setData(undefined)
        setError(failure(reason))
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [client, controller])

  const restoreFocus = useCallback(() => {
    const target = focus.current?.isConnected ? focus.current : createButton.current
    target?.focus()
  }, [])

  useEffect(() => {
    if (saved && !loading) restoreFocus()
  }, [saved, loading, restoreFocus])

  function close() {
    setEdit(undefined)
    requestAnimationFrame(restoreFocus)
  }
  async function submit(change: Mutation) {
    await client.mutate(change)
    if (controller.signal.aborted) return
    if (edit?.action === 'createUser') setSearch('')
    setEdit(undefined)
    setLoading(true)
    setSaved(true)
    reload(new AbortController())
  }

  const members = useMemo(() => {
    const byGroup = new Map<string, Set<string>>()
    for (const { groupId, userId } of data?.memberships ?? []) {
      const ids = byGroup.get(groupId) ?? new Set<string>()
      ids.add(userId)
      byGroup.set(groupId, ids)
    }
    return byGroup
  }, [data])
  const activeOwners = data?.users.filter((u) => u.active && members.get('owner')?.has(u.id))
  const lastOwner = activeOwners?.length === 1 ? activeOwners[0].id : undefined
  const filtered = data?.users.filter((user) =>
    user.username.toLocaleLowerCase(locale).includes(search.trim().toLocaleLowerCase(locale)),
  )

  function actions(name: string, items: Edit[], blocked?: Message) {
    return (
      <Menu position="bottom-end" shadow="sm" width={228} returnFocus>
        <Menu.Target>
          <Button
            disabled={loading}
            size="compact-sm"
            variant="subtle"
            color="var(--brand-primary)"
            aria-label={t('actionsFor', { name })}
            onClick={(e) => {
              focus.current = e.currentTarget
            }}
            onKeyDown={(e) => {
              focus.current = e.currentTarget
            }}
          >
            {t('actions')} <span aria-hidden="true">⌄</span>
          </Button>
        </Menu.Target>
        <Menu.Dropdown>
          {items.map((item) => {
            const danger =
              item.action === 'deleteGroup' ||
              item.action === 'deactivate' ||
              item.action === 'revoke'
            return (
              <Menu.Item
                key={item.action}
                color={danger ? 'var(--error-fg)' : undefined}
                disabled={
                  !!blocked && (item.action === 'deactivate' || item.action === 'deleteGroup')
                }
                onClick={() => {
                  setSaved(false)
                  setEdit(item)
                }}
                leftSection={
                  item.action === 'deleteGroup' ? (
                    <svg
                      aria-hidden="true"
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7" />
                    </svg>
                  ) : undefined
                }
              >
                {t(item.action)}
              </Menu.Item>
            )
          })}
          {blocked && (
            <Text size="xs" c="dimmed" p="xs">
              {t(blocked)}
            </Text>
          )}
        </Menu.Dropdown>
      </Menu>
    )
  }

  return (
    <main className="admin">
      <Group justify="space-between" mb="lg">
        <Group gap="xs">
          <img alt="" src="/favicon.svg" width={42} height={42} />
          <Title order={1}>{t('title')}</Title>
        </Group>
        <Button component="a" href="/" variant="default">
          ← {t('account')}
        </Button>
      </Group>
      <Paper radius="lg" className="admin-panel">
        <Tabs
          value={tab}
          onChange={(value) => {
            if (value) setTab(value)
            setSaved(false)
          }}
          color="var(--brand-primary)"
        >
          <Tabs.List>
            <Tabs.Tab disabled={uploading} value="users">
              {t('users')}
            </Tabs.Tab>
            <Tabs.Tab disabled={uploading} value="groups">
              {t('groups')}
            </Tabs.Tab>
            <Tabs.Tab value="documents">{t('documents')}</Tabs.Tab>
          </Tabs.List>
          <Tabs.Panel value={tab}>
            {tab === 'documents' ? (
              <Documents
                client={client}
                t={t}
                locale={locale}
                uploading={uploading}
                setUploading={setUploading}
              />
            ) : error ? (
              <Group p="md">
                <Text role="alert" c="var(--error-fg)">
                  {t(error)}
                </Text>
                <Button variant="default" onClick={() => reload(new AbortController())}>
                  {t('retry')}
                </Button>
              </Group>
            ) : (
              <>
                <Group className="admin-tools" gap="xs">
                  {usersTab && (
                    <TextInput
                      type="search"
                      placeholder={t('search')}
                      aria-label={t('search')}
                      value={search}
                      onChange={(event) => setSearch(event.currentTarget.value)}
                    />
                  )}
                  <Button
                    variant="default"
                    disabled={loading}
                    onClick={() => {
                      setSaved(false)
                      reload(new AbortController())
                    }}
                  >
                    {t('refresh')}
                  </Button>
                  <Button
                    ref={createButton}
                    color="var(--action-primary)"
                    disabled={loading}
                    onClick={(event) => {
                      focus.current = event.currentTarget
                      setSaved(false)
                      setEdit({ action: usersTab ? 'createUser' : 'createGroup' })
                    }}
                  >
                    <span aria-hidden="true">＋&nbsp;</span>
                    {t(usersTab ? 'createUser' : 'createGroup')}
                  </Button>
                </Group>
                {loading && <div role="status">{t('loading')}</div>}
                {data && (
                  <>
                    <Table
                      verticalSpacing="xs"
                      horizontalSpacing="md"
                      highlightOnHover
                      aria-label={t(usersTab ? 'users' : 'groups')}
                    >
                      <Table.Thead>
                        <Table.Tr>
                          <Table.Th>{t(usersTab ? 'username' : 'groupName')}</Table.Th>
                          {usersTab && <Table.Th>{t('status')}</Table.Th>}
                          <Table.Th>{t(usersTab ? 'groups' : 'members')}</Table.Th>
                          <Table.Th>{t('actions')}</Table.Th>
                        </Table.Tr>
                      </Table.Thead>
                      <Table.Tbody>
                        {usersTab
                          ? filtered?.map((user) => {
                              const groups = data.groups.filter((g) =>
                                members.get(g.id)?.has(user.id),
                              )
                              return (
                                <Table.Tr key={user.id}>
                                  <Table.Th scope="row">{user.username}</Table.Th>
                                  <Table.Td>
                                    <Badge
                                      size="sm"
                                      variant="light"
                                      color={user.active ? 'teal' : 'gray'}
                                    >
                                      {t(user.active ? 'active' : 'inactive')}
                                    </Badge>
                                  </Table.Td>
                                  <Table.Td data-label={t('groups')}>
                                    {groups.map((g) => g.name).join(', ') || '—'}
                                  </Table.Td>
                                  <Table.Td>
                                    {actions(
                                      user.username,
                                      [
                                        { action: 'renameUser', user },
                                        { action: 'editGroups', user },
                                        { action: 'reset', user },
                                        { action: 'revoke', user },
                                        { action: user.active ? 'deactivate' : 'activate', user },
                                      ],
                                      user.id === lastOwner ? 'last_active_owner' : undefined,
                                    )}
                                  </Table.Td>
                                </Table.Tr>
                              )
                            })
                          : data.groups.map((group) => {
                              const count = members.get(group.id)?.size ?? 0
                              const protectedGroup = group.id === 'owner'
                              const items: Edit[] = [{ action: 'manageMembers', group }]
                              if (!protectedGroup)
                                items.push(
                                  { action: 'renameGroup', group },
                                  { action: 'deleteGroup', group },
                                )
                              return (
                                <Table.Tr key={group.id}>
                                  <Table.Th scope="row">
                                    {group.name}{' '}
                                    {protectedGroup && (
                                      <Badge size="sm" color="var(--brand-primary)" variant="light">
                                        {t('protected')}
                                      </Badge>
                                    )}
                                  </Table.Th>
                                  <Table.Td data-label={t('members')}>
                                    {count.toLocaleString(locale)}
                                  </Table.Td>
                                  <Table.Td>
                                    {actions(
                                      group.name,
                                      items,
                                      protectedGroup
                                        ? 'protected_group'
                                        : count
                                          ? 'group_not_empty'
                                          : undefined,
                                    )}
                                  </Table.Td>
                                </Table.Tr>
                              )
                            })}
                      </Table.Tbody>
                    </Table>
                    {(usersTab ? !filtered?.length : !data.groups.length) && (
                      <Text p="md">
                        {t(usersTab ? (search ? 'noMatch' : 'noUsers') : 'noGroups')}
                      </Text>
                    )}
                    {saved && !loading && (
                      <div role="status" className="connected">
                        {t('saved')}
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </Tabs.Panel>
        </Tabs>
      </Paper>
      {edit && data && (
        <AdminDialog
          edit={edit}
          data={data}
          t={t}
          lastOwner={lastOwner}
          close={close}
          submit={submit}
        />
      )}
    </main>
  )
}
