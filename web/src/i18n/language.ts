import { createContext, use } from "react";
import { en, type Texts } from "./en.ts";
import { tr } from "./tr.ts";

export const LANGUAGES = { en: "English", tr: "Türkçe" } as const;
export type Language = keyof typeof LANGUAGES;
export const TEXTS: Record<Language, Texts> = { en, tr };

type LanguageChoice = {
  language: Language;
  t: Texts;
  setLanguage: (language: Language) => void;
};

export const LanguageContext = createContext<LanguageChoice>({
  language: "en",
  t: en,
  setLanguage: () => {},
});

export function useLanguage(): LanguageChoice {
  return use(LanguageContext);
}

export function useTexts(): Texts {
  return use(LanguageContext).t;
}
