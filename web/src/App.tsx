import { QueryClientProvider } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import type { BeatApi } from './api/beatApi.ts'
import { ApiContext } from './api/context.ts'
import { createQueryClient } from './api/queries.ts'
import { LANGUAGES, LanguageContext, TEXTS, type Language } from './i18n/language.ts'
import { Studio } from './studio/Studio.tsx'

const STORED_LANGUAGE = 'usul-beat-language'

function storedLanguage(): Language {
  const stored = localStorage.getItem(STORED_LANGUAGE)
  return stored && stored in LANGUAGES ? (stored as Language) : 'en'
}

export function App({ api }: { api: BeatApi }) {
  const [client] = useState(createQueryClient)
  const [language, setLanguage] = useState(storedLanguage)
  const choice = useMemo(() => ({ language, t: TEXTS[language], setLanguage }), [language])

  useEffect(() => {
    document.documentElement.lang = language
    document.title = TEXTS[language].title
    localStorage.setItem(STORED_LANGUAGE, language)
  }, [language])

  return (
    <QueryClientProvider client={client}>
      <ApiContext value={api}>
        <LanguageContext value={choice}>
          <Studio />
        </LanguageContext>
      </ApiContext>
    </QueryClientProvider>
  )
}
