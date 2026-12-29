import { Group } from '@mantine/core'
import { type Language, languages } from '@nubbist/i18n'
import { createCatalog } from '@nubbist/i18n/messages'
import { useLayoutEffect } from 'react'
import { useTranslation } from 'react-i18next'
import en from '../locales/en/shell.json'
import it from '../locales/it/shell.json'

const i18n = createCatalog('shell', en, it)
export type Translate = (key: keyof typeof en, values?: Record<string, string | number>) => string

export function useShell(language: Language): Translate {
  const { t } = useTranslation('shell', { i18n, lng: language })
  useLayoutEffect(() => {
    document.documentElement.lang = language
  }, [language])
  return (key, values) => t(key, values ?? {})
}

export function Languages({
  language,
  label,
  onChange,
}: {
  language: Language
  label: string
  onChange: (value: Language) => void
}) {
  return (
    <Group gap={2} role="group" aria-label={label} className="languages">
      {languages.map((code) => (
        <button
          type="button"
          key={code}
          lang={code}
          aria-pressed={language === code}
          onClick={() => onChange(code)}
        >
          {code === 'en' ? 'English' : 'Italiano'}
        </button>
      ))}
    </Group>
  )
}
