import { Badge, Button, Group, Modal, Stack, Table, Text, TextInput } from '@mantine/core'
import type { AdminDocument, InspectionReport } from '@nubbist/contracts/admin'
import type { Locale } from '@nubbist/i18n'
import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react'
import { Admission } from './Admission'
import { type adminClient, failure, type Message, type TranslateAdmin } from './admin'

type Props = { client: ReturnType<typeof adminClient>; t: TranslateAdmin }

export function Documents({
  client,
  t,
  locale,
  uploading,
  setUploading,
}: Props & {
  locale: Locale
  uploading: boolean
  setUploading: (value: boolean) => void
}) {
  const [rows, setRows] = useState<AdminDocument[]>()
  const [error, setError] = useState<Message>()
  const [notice, setNotice] = useState<Message>()
  const [selected, setSelected] = useState<{ row: AdminDocument; action: 'review' | 'access' }>()
  const focusId = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!selected && rows && focusId.current) {
      document.getElementById(focusId.current)?.focus()
      focusId.current = undefined
    }
  }, [selected, rows])
  const refresh = useCallback(async () => {
    setRows(undefined)
    setError(undefined)
    try {
      setRows(await client.documents())
    } catch (reason) {
      setError(failure(reason))
    }
  }, [client])
  useEffect(() => {
    void refresh()
  }, [refresh])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (uploading || !rows) return
    const form = event.currentTarget
    const input = new FormData(form)
    const file = input.get('snapshot')
    const name = String(input.get('name')).trim()
    if (!name) return setNotice('invalid_document_name')
    if (!(file instanceof File) || !file.size) return setNotice('snapshot_empty')
    setUploading(true)
    setNotice(undefined)
    try {
      const result = await client.upload(name, file)
      focusId.current = `review-${result.id}`
      setNotice(result.cleanupPending ? 'cleanupCommitted' : 'uploaded')
    } catch (reason) {
      const code = failure(reason)
      if (code !== 'network' && code !== 'admin_failed') {
        setNotice(code)
        return
      }
      // A lost response can follow a commit. Never replay the selected file.
      setNotice('uploadUnknown')
    } finally {
      setUploading(false)
    }
    form.reset()
    refresh()
  }
  return (
    <>
      <form className="upload" onSubmit={submit}>
        <Text size="sm">{t('snapshotHint')}</Text>
        <Group align="end" gap="xs">
          <TextInput name="name" label={t('documentName')} required disabled={uploading} />
          <TextInput
            name="snapshot"
            label={t('snapshot')}
            type="file"
            required
            disabled={uploading}
          />
          <Button type="submit" color="var(--action-primary)" disabled={!rows || uploading}>
            {t('upload')}
          </Button>
        </Group>
      </form>
      {uploading && <div role="status">{t('uploading')}</div>}
      {notice && (
        <Text p="sm" role={notice === 'uploaded' || notice === 'saved' ? 'status' : 'alert'}>
          {t(notice)}
        </Text>
      )}
      <Group justify="space-between" p="sm">
        {error ? (
          <Text role="alert" c="var(--error-fg)">
            {t(error)}
          </Text>
        ) : (
          <Text fw={600}>
            {t(!rows ? 'loadingDocuments' : rows.length ? 'documents' : 'noDocuments')}
          </Text>
        )}
        <Button
          variant="default"
          size="compact-sm"
          disabled={uploading || (!rows && !error)}
          onClick={refresh}
        >
          {t('refresh')}
        </Button>
      </Group>
      {rows && rows.length > 0 && (
        <Table
          aria-label={t('documents')}
          verticalSpacing="xs"
          horizontalSpacing="md"
          highlightOnHover
        >
          <Table.Thead>
            <Table.Tr>
              <Table.Th>{t('documentName')}</Table.Th>
              <Table.Th>{t('status')}</Table.Th>
              <Table.Th>{t('registered')}</Table.Th>
              <Table.Th>{t('actions')}</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rows.map((row) => (
              <Table.Tr key={row.id}>
                <Table.Th scope="row">
                  {row.name}
                  <Text size="xs" c="dimmed">
                    {row.id}
                  </Text>
                </Table.Th>
                <Table.Td data-label={t('status')}>
                  <Badge
                    size="sm"
                    variant="light"
                    color={row.state === 'active' ? 'teal' : 'orange'}
                  >
                    {t(row.state)}
                  </Badge>
                </Table.Td>
                <Table.Td data-label={t('registered')}>
                  {new Date(row.registeredAt).toLocaleString(locale)}
                </Table.Td>
                <Table.Td>
                  {(['review', 'access'] as const).map((action) => (
                    <Button
                      key={action}
                      variant="subtle"
                      size="compact-sm"
                      disabled={uploading}
                      id={`${action}-${row.id}`}
                      onClick={(event) => {
                        focusId.current = event.currentTarget.id
                        setSelected({ row, action })
                      }}
                    >
                      {t(action)}
                    </Button>
                  ))}
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}
      {selected?.action === 'access' && (
        <Admission row={selected.row} t={t} client={client} close={() => setSelected(undefined)} />
      )}
      {selected?.action === 'review' && (
        <Review
          row={selected.row}
          t={t}
          client={client}
          close={() => setSelected(undefined)}
          saved={() => {
            setSelected(undefined)
            setNotice('saved')
            refresh()
          }}
        />
      )}
    </>
  )
}

function Review({
  row,
  t,
  client,
  close,
  saved,
}: Props & { row: AdminDocument; close: () => void; saved: () => void }) {
  const [report, setReport] = useState<InspectionReport>()
  const [error, setError] = useState<Message>()
  const [busy, setBusy] = useState(false)
  const active = row.state === 'active'
  useEffect(() => {
    let current = true
    client
      .report(row.id)
      .then((result) => {
        if (current) setReport(result)
      })
      .catch((reason) => {
        if (current) setError(failure(reason))
      })
    return () => {
      current = false
    }
  }, [client, row.id])
  async function change() {
    setBusy(true)
    setError(undefined)
    try {
      await client.mutate({
        path: `documents/${row.id}`,
        method: 'PATCH',
        body: { state: active ? 'pending_review' : 'active' },
      })
      saved()
    } catch (reason) {
      setError(failure(reason))
      setBusy(false)
    }
  }
  return (
    <Modal
      opened
      title={t('inspection')}
      size="lg"
      onClose={() => {
        if (!busy) close()
      }}
      closeButtonProps={{ 'aria-label': t('close'), disabled: busy }}
    >
      <Stack gap="sm" className="admin-dialog">
        <div>
          <Text fw={600}>{row.name}</Text>
          <Text size="xs">{row.id}</Text>
        </div>
        {report ? (
          <div className="schema">
            {report.sources.map((source) => (
              <details key={source.name}>
                <summary>
                  <strong>{source.name}</strong> · {t(source.kind)} {source.strict ? 'STRICT' : ''}{' '}
                  · {t(source.compatibility)}
                </summary>
                {source.diagnostics.map((d) => (
                  <Text key={JSON.stringify(d)} size="sm" c="var(--error-fg)">
                    {t(d.code)}{' '}
                    {d.column ??
                      d.trigger ??
                      (d.foreignKey !== undefined ? `#${d.foreignKey}` : '')}
                  </Text>
                ))}
                <Text size="sm">
                  {t('primaryKey')} · {source.primaryKey.join(', ') || '—'}
                </Text>
                <Text size="sm" fw={600}>
                  {t('columns')}
                </Text>
                {source.columns.map((c) => (
                  <Text size="sm" key={c.name}>
                    {c.name} · {c.declaredType || '—'} → {c.affinity} ·{' '}
                    {c.nullable ? 'NULL' : 'NOT NULL'}
                  </Text>
                ))}
                {source.foreignKeys.map((key) => (
                  <Text size="sm" key={key.id}>
                    #{key.id} · {key.columns.map((c) => c.from).join(', ')} → {key.table} (
                    {key.columns.map((c) => c.to ?? '?').join(', ')}) · ON DELETE {key.onDelete} ·
                    ON UPDATE {key.onUpdate}
                  </Text>
                ))}
                {[source, ...source.indexes, ...source.triggers].map((item) => (
                  <pre key={item.sql ?? item.name}>{item.sql ?? item.name}</pre>
                ))}
              </details>
            ))}
          </div>
        ) : (
          !error && <div role="status">{t('loadingReport')}</div>
        )}
        {error && (
          <Text role="alert" c="var(--error-fg)">
            {t(error)}
          </Text>
        )}
        <Text size="sm">{t(active ? 'suspendHint' : 'activateHint')}</Text>
        <Group justify="flex-end" gap="xs">
          <Button variant="default" onClick={close} disabled={busy}>
            {t('cancel')}
          </Button>
          <Button
            color={active ? 'var(--error-fg)' : 'var(--action-primary)'}
            disabled={busy || (!active && !report)}
            onClick={change}
          >
            {t(active ? 'suspendDocument' : 'activateDocument')}
          </Button>
        </Group>
      </Stack>
    </Modal>
  )
}
