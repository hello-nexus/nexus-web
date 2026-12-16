import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../../styles/variables.scss';
import '../../styles/global.scss';
import { I18nProvider } from '../../lib/i18n';
import enTranslations from '../../locales/en.json';
import { RepApp } from './RepApp';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider initialLanguage="en" initialTranslations={enTranslations}>
      <RepApp />
    </I18nProvider>
  </StrictMode>,
);
