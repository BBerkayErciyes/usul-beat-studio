import { QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { BeatApi, Length } from "./api/beatApi.ts";
import { ApiContext } from "./api/context.ts";
import { createQueryClient } from "./api/queries.ts";
import {
  LANGUAGES,
  LanguageContext,
  TEXTS,
  type Language,
} from "./i18n/language.ts";
import type { Texts } from "./i18n/en.ts";
import { Studio } from "./studio/Studio.tsx";

const STORED_LANGUAGE = "usul-beat-language";

function storedLanguage(): Language {
  const stored = localStorage.getItem(STORED_LANGUAGE);
  return stored && stored in LANGUAGES ? (stored as Language) : "en";
}

type Props = {
  api: BeatApi;
  texts?: Record<Language, Texts>;
  /** The lengths that can be made. */
  lengths?: readonly Length[];
  /** Stands above the settings. */
  introduction?: ReactNode;
};

export function App({ api, texts = TEXTS, lengths, introduction }: Props) {
  const [client] = useState(createQueryClient);
  const [language, setLanguage] = useState(storedLanguage);
  const choice = useMemo(
    () => ({ language, t: texts[language], setLanguage }),
    [language, texts],
  );

  useEffect(() => {
    document.documentElement.lang = language;
    document.title = texts[language].title;
    localStorage.setItem(STORED_LANGUAGE, language);
  }, [language, texts]);

  return (
    <QueryClientProvider client={client}>
      <ApiContext value={api}>
        <LanguageContext value={choice}>
          <Studio introduction={introduction} lengths={lengths} />
        </LanguageContext>
      </ApiContext>
    </QueryClientProvider>
  );
}
