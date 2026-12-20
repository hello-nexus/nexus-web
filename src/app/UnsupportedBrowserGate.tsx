import { type ReactNode, useSyncExternalStore } from 'react';
import { ShieldAlert } from 'lucide-react';
import { EmptyState } from '../components/common/EmptyState/EmptyState';
import { formatList } from '../components/common/Nexus2WelcomeScreen/nexus2WelcomeUtils';
import { getUnsupportedBrowser, subscribeUnsupportedBrowser } from '../api/auth';
import { useTranslation } from '../lib/i18n';
import styles from './UnsupportedBrowserGate.module.scss';

/** Replaces the dashboard when the service refused to pair this browser because it is not on its list. */
export function UnsupportedBrowserGate({ children }: { children: ReactNode }) {
  const supported = useSyncExternalStore(subscribeUnsupportedBrowser, getUnsupportedBrowser);
  const { t, language } = useTranslation();
  if (supported === null) return <>{children}</>;
  return (
    <main className={styles.root}>
      <EmptyState
        hero
        icon={<ShieldAlert />}
        title={t('app.unsupportedBrowser.title')}
        hint={supported.length > 0
          ? t('app.unsupportedBrowser.body', { browsers: formatList(supported, language) })
          : t('app.unsupportedBrowser.bodyNoList')}
      />
    </main>
  );
}
