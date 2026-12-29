import { createInstance, type ResourceLanguage } from 'i18next'
import english from '../locales/en/common.json' with { type: 'json' }
import italian from '../locales/it/common.json' with { type: 'json' }

// Each bundle owns its resources. Fixed translators never mutate another frame's language.
export function createCatalog(namespace: string, en: ResourceLanguage, it: ResourceLanguage) {
  const instance = createInstance()
  void instance.init({
    initAsync: false,
    lng: 'en',
    fallbackLng: 'en',
    defaultNS: namespace,
    ns: [namespace, 'common'],
    fallbackNS: 'common',
    returnEmptyString: false,
    interpolation: { escapeValue: false },
    resources: {
      en: { common: english, [namespace]: en },
      it: { common: italian, [namespace]: it },
    },
  })
  return instance
}

export const common = createCatalog('common', english, italian)
