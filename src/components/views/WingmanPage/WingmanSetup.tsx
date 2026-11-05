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
  /** Turns the Wingman switch on with all permissions when it is off; resolves false on failure. */
  onEnable: () => Promise<boolean>;
  /** Called once a local model is active, so the page re-reads status. */
  onLocalReady: () => void;
  onChooseProvider: (patch: WingmanConfigPatch) => void;
}

const LOCAL_BULLETS = ['wingman.setup.local.bullet1', 'wingman.setup.local.bullet2', 'wingman.setup.local.bullet3'] as const;
const PREMIUM_BULLETS = ['wingman.setup.premium.bullet1', 'wingman.setup.premium.bullet2', 'wingman.setup.premium.bullet3'] as const;

/** Shown in place of the stream while no Wingman provider is available. */
export function WingmanSetup({ status, serviceOnline, onEnable, onLocalReady, onChooseProvider }: WingmanSetupProps) {
  const { t } = useTranslation();
  const [localOpen, setLocalOpen] = useState(false);
  const premium = premiumProvider(status);
  const [starting, setStarting] = useState(false);

  const startLocal = async () => {
    setStarting(true);
    const ok = await onEnable();
    setStarting(false);
    if (ok) setLocalOpen(true);
  };

  const choosePremium = async () => {
    if (!premium) return;
    setStarting(true);
    const ok = await onEnable();
    setStarting(false);
    if (ok) onChooseProvider({ provider: premium.id, model: premium.models[0]?.id });
  };

  return (
    <div className={styles.setup}>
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
              <Button tone="accent" loading={starting} onClick={() => { void startLocal(); }}>{t('wingman.setup.local.action')}</Button>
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
              loading={starting}
              onClick={() => { void choosePremium(); }}
            >
              {premium ? t('wingman.setup.premium.action') : t('wingman.setup.premium.soon')}
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
