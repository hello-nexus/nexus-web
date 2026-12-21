import { useEffect, useRef, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Button } from '../../common/Button/Button';
import { SettingRow } from '../../common/SettingRow/SettingRow';
import { Notice } from '../../common/Notice/Notice';
import { fetchAiCertificate } from '../../../api/aiIntegration';
import { useTranslation } from '../../../lib/i18n';
import styles from './SettingsView.module.scss';

const CERTIFICATE_FILE_NAME = 'nexus-local.crt';

/** Steps for trusting this PC's certificate on another device, shown while remote connections are on. */
export function RemoteMcpTrust({ fingerprint, disabled }: { fingerprint: string; disabled: boolean }) {
  const { t } = useTranslation();
  const [saveFailed, setSaveFailed] = useState(false);
  // Kept until the next save or unmount: the download reads the URL after click() returns.
  const urlRef = useRef<string | null>(null);
  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current); }, []);

  const saveCertificate = async () => {
    const blob = await fetchAiCertificate().catch(() => null);
    setSaveFailed(!blob);
    if (!blob) return;
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    const url = URL.createObjectURL(blob);
    urlRef.current = url;
    const a = document.createElement('a');
    a.href = url;
    a.download = CERTIFICATE_FILE_NAME;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <>
      <Notice tone="info" role="status">{t('settings.ai.remote.switchOnce')}</Notice>
      <SettingRow
        label={t('settings.ai.remote.cert.label')}
        icon={<ShieldCheck />}
        iconLeading="subtle"
        description={t('settings.ai.remote.cert.description')}
      >
        <Button type="button" tone="accent" size="sm" onClick={() => void saveCertificate()} disabled={disabled || !fingerprint}>
          {t('settings.ai.remote.cert.save')}
        </Button>
      </SettingRow>
      {saveFailed && <p className={styles.note}>{t('settings.ai.remote.cert.saveFailed')}</p>}
      <ol className={styles.trustSteps}>
        <li>{t('settings.ai.remote.steps.copy', { file: CERTIFICATE_FILE_NAME })}</li>
        <li>
          {t('settings.ai.remote.steps.fingerprint')}
          <span className={styles.fingerprint}>{fingerprint}</span>
        </li>
        <li>
          {t('settings.ai.remote.steps.trust')}
          <ul>
            <li>{t('settings.ai.remote.steps.windows')}</li>
            <li>{t('settings.ai.remote.steps.mac')}</li>
            <li>{t('settings.ai.remote.steps.linux')}</li>
            <li>{t('settings.ai.remote.steps.node')}</li>
          </ul>
        </li>
        <li>{t('settings.ai.remote.steps.address')}</li>
      </ol>
    </>
  );
}
