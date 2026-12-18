import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../../styles/variables.scss';
import '../../styles/global.scss';
import { matchBrowserLanguage } from '../../lib/browserLanguage';
import { I18nProvider } from '../../lib/i18n';
import enTranslations from '../../locales/en.json';
import { ConsoleApp } from './ConsoleApp';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider initialLanguage={matchBrowserLanguage(navigator.languages ?? [navigator.language]) ?? 'en'} initialTranslations={enTranslations}>
      <ConsoleApp repOrigin={import.meta.env.VITE_ASSIST_REP_ORIGIN as string | undefined} />
    </I18nProvider>
  </StrictMode>,
);
