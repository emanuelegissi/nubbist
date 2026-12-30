import { Button, Group, Modal, PasswordInput, Stack, Text, TextInput } from '@mantine/core'
import {
  type AdminGroup,
  type AdminUser,
  type Directory,
  groupName,
  newUser,
  passwordReset,
  userChange,
} from '@nubbist/contracts/admin'
import { type FormEvent, useLayoutEffect, useRef, useState } from 'react'
import { failure, type Message, type Mutation, type TranslateAdmin } from './admin'

export type Edit =
  | { action: 'createUser' | 'createGroup' }
  | {
      action: 'renameUser' | 'activate' | 'deactivate' | 'reset' | 'revoke' | 'editGroups'
      user: AdminUser
    }
  | { action: 'renameGroup' | 'deleteGroup' | 'manageMembers'; group: AdminGroup }

type Membership = { user: AdminUser; group: AdminGroup; remove: boolean }

const warnings = {
  activate: 'activateMessage',
  deactivate: 'deactivateMessage',
  reset: 'resetMessage',
  revoke: 'revokeMessage',
  deleteGroup: 'deleteMessage',
} as const

function Password({ name, label, t }: { name: string; label: string; t: TranslateAdmin }) {
  const ref = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    const input = ref.current
    return () => {
      if (input) input.value = ''
    }
  }, [])
  const [visible, setVisible] = useState(false)
  return (
    <PasswordInput
      ref={ref}
      name={name}
      label={label}
      autoComplete="new-password"
      required
      withAsterisk={false}
      visible={visible}
      onVisibilityChange={setVisible}
      visibilityToggleFocusable
      visibilityToggleButtonProps={{ 'aria-label': t(visible ? 'hide' : 'show') }}
    />
  )
}

const encode = encodeURIComponent

export function AdminDialog({
  edit,
  data,
  lastOwner,
  t,
  close,
  submit,
}: {
  edit: Edit
  data: Directory
  lastOwner?: string
  t: TranslateAdmin
  close: () => void
  submit: (change: Mutation) => Promise<void>
}) {
  const [member, setMember] = useState<Membership>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<Message>()
  const { action } = edit
  const picker = !member && (action === 'editGroups' || action === 'manageMembers')
  const target = 'user' in edit ? edit.user.username : 'group' in edit ? edit.group.name : ''
  const userName = action === 'createUser' || action === 'renameUser'
  const group = action === 'createGroup' || action === 'renameGroup'
  const password = action === 'createUser' || action === 'reset'
  const warning = action in warnings ? warnings[action as keyof typeof warnings] : undefined
  const title = member ? (member.remove ? 'removeMember' : 'addMember') : action
  const destructive =
    member?.remove || ['deleteGroup', 'deactivate', 'reset', 'revoke'].includes(action)

  function prepare(form: FormData): Mutation | undefined {
    if (member)
      return {
        method: member.remove ? 'DELETE' : 'PUT',
        path: `groups/${encode(member.group.id)}/members/${encode(member.user.id)}`,
      }
    const name = form.get('name')
    const secret = form.get('password')
    if ((group || userName) && !String(name ?? '').trim()) {
      setError('required')
      return
    }
    if (password && !secret) {
      setError('passwordRequired')
      return
    }
    if (password && secret !== form.get('confirm')) {
      setError('mismatch')
      return
    }
    switch (edit.action) {
      case 'createUser':
        return {
          method: 'POST',
          path: 'users',
          body: newUser.parse({ username: name, password: secret }),
        }
      case 'createGroup':
        return { method: 'POST', path: 'groups', body: groupName.parse({ name }) }
      case 'renameUser':
        return {
          method: 'PATCH',
          path: `users/${encode(edit.user.id)}`,
          body: userChange.parse({ username: name }),
        }
      case 'renameGroup':
        return {
          method: 'PATCH',
          path: `groups/${encode(edit.group.id)}`,
          body: groupName.parse({ name }),
        }
      case 'activate':
      case 'deactivate':
        return {
          method: 'PATCH',
          path: `users/${encode(edit.user.id)}`,
          body: userChange.parse({ active: action === 'activate' }),
        }
      case 'reset':
        return {
          method: 'POST',
          path: `users/${encode(edit.user.id)}/password`,
          body: passwordReset.parse({ password: secret }),
        }
      case 'revoke':
        return { method: 'DELETE', path: `users/${encode(edit.user.id)}/sessions` }
      case 'deleteGroup':
        return { method: 'DELETE', path: `groups/${encode(edit.group.id)}` }
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setError(undefined)
    let change: Mutation | undefined
    try {
      change = prepare(new FormData(event.currentTarget))
    } catch {
      setError('invalid_request')
      return
    }
    if (!change) return
    setBusy(true)
    try {
      await submit(change)
    } catch (reason) {
      setError(failure(reason))
      setBusy(false)
    }
  }

  function option(user: AdminUser, group: AdminGroup, label: string) {
    const remove = data.memberships.some((m) => m.groupId === group.id && m.userId === user.id)
    const locked = group.id === 'owner' && lastOwner === user.id
    return (
      <li key={action === 'editGroups' ? group.id : user.id}>
        <span>{label}</span>
        <Button
          size="xs"
          variant="subtle"
          color={remove ? 'var(--error-fg)' : 'var(--brand-primary)'}
          disabled={locked}
          onClick={() => setMember({ user, group, remove })}
        >
          {t(remove ? 'remove' : 'add')}
        </Button>
      </li>
    )
  }

  return (
    <Modal
      opened
      centered
      size="sm"
      title={t(title)}
      className="admin-dialog"
      key={title}
      closeButtonProps={{ 'aria-label': t('close'), disabled: busy }}
      onClose={() => {
        if (!busy) close()
      }}
      returnFocus={false}
    >
      {picker ? (
        <Stack gap="sm">
          <Text fw={600}>{target}</Text>
          {lastOwner &&
            ((action === 'manageMembers' && edit.group.id === 'owner') ||
              (action === 'editGroups' && lastOwner === edit.user.id)) && (
              <Text size="sm" c="dimmed">
                {t('last_active_owner')}
              </Text>
            )}
          <ul className="member-list">
            {'user' in edit
              ? data.groups.map((g) => option(edit.user, g, g.name))
              : 'group' in edit && data.users.map((u) => option(u, edit.group, u.username))}
          </ul>
          <Button variant="default" data-autofocus onClick={close}>
            {t('close')}
          </Button>
        </Stack>
      ) : (
        <form method="post" noValidate onSubmit={save}>
          <Stack gap="sm">
            {member && (
              <>
                <Text>
                  {t(member.remove ? 'removeMessage' : 'addMessage', {
                    user: member.user.username,
                    group: member.group.name,
                  })}
                </Text>
                {member.group.id === 'owner' && (
                  <Text size="sm" fw={600}>
                    {t(member.remove ? 'withdraw' : 'grant')}
                  </Text>
                )}
              </>
            )}
            {warning && (
              <>
                <Text fw={600}>{target}</Text>
                <Text size="sm">{t(warning)}</Text>
              </>
            )}
            {(group || userName) && (
              <TextInput
                name="name"
                label={t(group ? 'groupName' : 'username')}
                defaultValue={target}
                required
                withAsterisk={false}
                autoComplete="off"
                data-autofocus
              />
            )}
            {password && (
              <>
                <Password name="password" label={t('password')} t={t} />
                <Password name="confirm" label={t('confirmPassword')} t={t} />
              </>
            )}
            {error && (
              <Text role="alert" size="sm" c="var(--error-fg)">
                {t(error)}
              </Text>
            )}
            <Group justify="flex-end" gap="xs" mt="xs">
              <Button
                type="button"
                variant="default"
                data-autofocus={warning || member ? true : undefined}
                disabled={busy}
                onClick={close}
              >
                {t('cancel')}
              </Button>
              <Button
                type="submit"
                color={destructive ? 'var(--error-fg)' : 'var(--action-primary)'}
                loading={busy}
              >
                {t(action === 'renameGroup' || action === 'renameUser' ? 'save' : title)}
              </Button>
            </Group>
          </Stack>
        </form>
      )}
    </Modal>
  )
}
