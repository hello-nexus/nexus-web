// Lightweight i18n - no dependencies.
// React context provides a t() that looks up keys from JSON translation files.
// Supports interpolation: t('key', { name: 'World' }) -> "Hello, {name}" -> "Hello, World"
//
// useTranslation is co-located with the provider; the hook binds to the
// context defined in this file.


import { createContext, useContext, useState, useEffect, useCallback, useMemo, type ReactNode } from 'react';
import type { Language } from './settings';
import { loadSettings } from './settings';

type Translations = Record<string, string>;

interface I18nContextValue {
  language: Language;
  t: (key: string, params?: Record<string, string | number>) => string;
  setLanguage: (lang: Language) => void;
}

const I18nContext = createContext<I18nContextValue>({
  language: 'en',
  t: (key) => key,
  setLanguage: () => {},
});

// All locale files - Vite's import.meta.glob loads them lazily.
const localeModules = import.meta.glob<{ default: Translations }>('../locales/*.json');

function resolveModulePath(lang: Language): string {
  return `../locales/${lang}.json`;
}

type LocaleLoaders = Record<string, () => Promise<{ default: Translations }>>;

/**
 * Loads the strings for `language` into `apply`. A load for a language the user
 * has since left must not land: loads settle in any order, so the stale one
 * would overwrite the current strings and leave the UI in the wrong language.
 */
export function useLocaleLoader(language: Language, loaders: LocaleLoaders, apply: (translations: Translations) => void) {
  useEffect(() => {
    const loader = loaders[resolveModulePath(language)];
    let current = true;
    if (loader) {
      // A failed load falls back to English so the UI never shows raw keys; with no English
      // loader either, the strings already on screen stay.
      const fallback = language === 'en' ? undefined : loaders[resolveModulePath('en')];
      loader().then(mod => { if (current) apply(mod.default); }).catch(err => {
        console.warn(`Could not load the ${language} locale`, err);
        if (fallback) fallback().then(mod => { if (current) apply(mod.default); }).catch(() => {});
      });
    }
    return () => { current = false; };
  }, [language, loaders, apply]);
}

/**
 * I18nProvider owns the language state; consumers change it through
 * useTranslation().setLanguage(). Local state here means the provider
 * re-renders first with the new language and the async locale-file load
 * fires immediately, avoiding a one-render lag on switch.
 *
 * `initialLanguage` overrides the persisted-settings default for surfaces
 * with their own detection (the marketing site matches navigator.languages).
 */
export function I18nProvider({ children, initialLanguage, initialTranslations }: {
  children: ReactNode;
  initialLanguage?: Language;
  /** Strings for `initialLanguage`, already loaded. A prerendered page must
   * hydrate with the same text it was rendered with; the lazy locale load
   * below lands one effect later, which is one render too late for that. */
  initialTranslations?: Translations;
}) {
  const [language, setLanguageState] = useState<Language>(
    () => initialLanguage ?? loadSettings().general.language);
  const [translations, setTranslations] = useState<Translations>(() => initialTranslations ?? {});

  useLocaleLoader(language, localeModules, setTranslations);

  const t = useCallback((key: string, params?: Record<string, string | number>): string => {
    const text = translations[key] ?? key;
    if (!params) return text;
    return text.replace(/\{([^{}]+)\}/g, (match, name: string) =>
      Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match,
    );
  }, [translations]);

  const setLanguage = useCallback((lang: Language) => {
    setLanguageState(lang);
  }, []);

  const value = useMemo<I18nContextValue>(
    () => ({ language, t, setLanguage }),
    [language, t, setLanguage],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useTranslation() {
  return useContext(I18nContext);
}
