import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import dialogsEn from "./locales/dialogs.en.json";
import dialogsJa from "./locales/dialogs.ja.json";
import editorsEn from "./locales/editors.en.json";
import editorsJa from "./locales/editors.ja.json";
import en from "./locales/en.json";
import ja from "./locales/ja.json";
import messagesEn from "./locales/messages.en.json";
import messagesJa from "./locales/messages.ja.json";
import { regionGoodNames } from "./regionGoodNames";

export const LANGUAGE_STORAGE_KEY = "fmg-language";
export const SUPPORTED_LANGUAGES = ["en", "ja"] as const;
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

export function isSupportedLanguage(value: string | null): value is SupportedLanguage {
  return value !== null && SUPPORTED_LANGUAGES.includes(value as SupportedLanguage);
}

function getInitialLanguage(): SupportedLanguage {
  const storedLanguage = typeof localStorage === "undefined" ? null : localStorage.getItem(LANGUAGE_STORAGE_KEY);
  return isSupportedLanguage(storedLanguage) ? storedLanguage : "en";
}

function setDocumentLanguage(language: SupportedLanguage): void {
  if (typeof document !== "undefined") document.documentElement.lang = language;
}

/**
 * Catalog files of each language, split by top-level section (docs/plan/fmg-hardcoded-text-i18n.md §6 7).
 * They are joined into one namespace, so a section must not appear in two files of a language.
 */
export const CATALOG_FILES = {
  en: { fmg: en, dialogs: dialogsEn, editors: editorsEn, messages: messagesEn },
  ja: { fmg: ja, dialogs: dialogsJa, editors: editorsJa, messages: messagesJa }
} as const;

const initialLanguage = getInitialLanguage();
setDocumentLanguage(initialLanguage);

void i18n
  .use(initReactI18next)
  .use(regionGoodNames)
  .init({
    postProcess: [regionGoodNames.name],
    resources: {
      en: { translation: Object.assign({}, ...Object.values(CATALOG_FILES.en)) },
      ja: { translation: Object.assign({}, ...Object.values(CATALOG_FILES.ja)) }
    },
    lng: initialLanguage,
    fallbackLng: "en",
    interpolation: { escapeValue: false }
  });

export function changeLanguage(language: SupportedLanguage): Promise<void> {
  if (typeof localStorage !== "undefined") localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
  setDocumentLanguage(language);
  return i18n.changeLanguage(language).then(() => undefined);
}

export default i18n;
