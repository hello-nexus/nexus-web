import { Cloud, HardDrive } from 'lucide-react';
import { useTranslation } from '../../../lib/i18n';
import { useState } from 'react';
import type { WingmanConfigPatch, WingmanStatus } from '../../../api/wingman';
import { Badge } from '../../common/Badge/Badge';
import { Button } from '../../common/Button/Button';
import { Card } from '../../common/Card/Card';
import { LocalAssistantControls } from '../SettingsView/LocalAssistantControls';
import { premiumProvider } from './premiumProvider';
import styles from './WingmanSetup.module.scss';

interface WingmanSetupProps {
  status: WingmanStatus;
  serviceOnline: boolean;
  /** Called once a local model is active, so the page re-reads status. */
  onLocalReady: () => void;
  onChooseProvider: (patch: WingmanConfigPatch) => void;
}

const LOCAL_BULLETS = ['wingman.setup.local.bullet1', 'wingman.setup.local.bullet2', 'wingman.setup.local.bullet3', 'wingman.setup.local.bullet4'] as const;
const PREMIUM_BULLETS = ['wingman.setup.premium.bullet1', 'wingman.setup.premium.bullet2', 'wingman.setup.premium.bullet3', 'wingman.setup.premium.bullet4'] as const;

/** Shown in place of the stream while no Wingman provider is available. */
export function WingmanSetup({ status, serviceOnline, onLocalReady, onChooseProvider }: WingmanSetupProps) {
  const { t } = useTranslation();
  const [localOpen, setLocalOpen] = useState(false);
  const premium = premiumProvider(status);

  return (
    <div className={styles.setup}>
      <h2 className={styles.heading}>{t('wingman.setup.heading')}</h2>
      <div className={styles.choices}>
        <Card title={t('wingman.setup.local.title')} icon={<HardDrive size={18} />} actions={<Badge label={t('wingman.setup.local.badge')} color="var(--good)" />} className={styles.choice}>
          <ul className={styles.bullets}>
            {LOCAL_BULLETS.map((key) => <li key={key}>{t(key)}</li>)}
          </ul>
          {localOpen ? (
            <div className={styles.localControls}>
              <LocalAssistantControls
                enabled
                serviceOnline={serviceOnline}
                onReadyChange={(ready) => { if (ready) onLocalReady(); }}
              />
            </div>
          ) : (
            <div className={styles.action}>
              <Button tone="accent" onClick={() => setLocalOpen(true)}>{t('wingman.setup.local.action')}</Button>
            </div>
          )}
        </Card>

        <Card title={t('wingman.setup.premium.title')} icon={<Cloud size={18} />} actions={<Badge label={t('wingman.setup.premium.badge')} color="var(--accent)" uppercase={false} />} className={styles.choice}>
          <ul className={styles.bullets}>
            {PREMIUM_BULLETS.map((key) => <li key={key}>{t(key)}</li>)}
          </ul>
          <div className={styles.action}>
            <Button
              tone="accent"
              disabled={!premium}
              onClick={() => { if (premium) onChooseProvider({ provider: premium.id, model: premium.models[0]?.id }); }}
            >
              {premium ? t('wingman.setup.premium.action') : t('wingman.setup.premium.soon')}
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
