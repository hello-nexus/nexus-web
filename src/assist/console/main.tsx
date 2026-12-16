import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../../styles/global.scss';
import { I18nProvider } from '../../lib/i18n';
import enTranslations from '../../locales/en.json';
import { ConsoleApp, type ConsoleBootstrapConfig } from './ConsoleApp';

function loadBootstrapConfig(): ConsoleBootstrapConfig {
  const directoryUrl =
    (import.meta.env.VITE_ASSIST_DIRECTORY_URL as string | undefined) ??
    'https://api.hellonexus.com/assist/directory';
  const rawKeys = import.meta.env.VITE_ASSIST_PINNED_DIR_KEYS as string | undefined;
  let pinnedDirKeys: Record<string, string> = {};
  if (rawKeys) {
    try {
      const parsed = JSON.parse(rawKeys) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        pinnedDirKeys = parsed as Record<string, string>;
      }
    } catch {
      // Fail closed during directory verification if pinned keys cannot be parsed.
      pinnedDirKeys = {};
    }
  }
  const rawMinVersion = Number.parseInt(
    String(import.meta.env.VITE_ASSIST_PINNED_MIN_VERSION ?? '1'),
    10,
  );
  const pinnedMinVersion = Number.isSafeInteger(rawMinVersion) && rawMinVersion >= 1 ? rawMinVersion : 1;

  return {
    directoryUrl,
    pinnedDirKeys,
    pinnedMinVersion,
  };
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider initialLanguage="en" initialTranslations={enTranslations}>
      <ConsoleApp config={loadBootstrapConfig()} />
    </I18nProvider>
  </StrictMode>,
);
