import { Cloud, Cpu } from 'lucide-react';
import classNames from 'classnames';
import { useTranslation } from '../../../lib/i18n';
import { Fragment, useState } from 'react';
import type { WingmanConfigPatch, WingmanStatus } from '../../../api/wingman';
import { Badge } from '../../common/Badge/Badge';
import { Button } from '../../common/Button/Button';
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

// One comparison per line; both columns share a grid row so the pairs line up.
const ROWS = [
  { local: 'wingman.setup.row1.local', premium: 'wingman.setup.row1.premium' },
  { local: 'wingman.setup.row2.local', premium: 'wingman.setup.row2.premium' },
  { local: 'wingman.setup.row3.local', premium: 'wingman.setup.row3.premium' },
  { local: 'wingman.setup.row4.local', premium: 'wingman.setup.row4.premium' },
  { local: 'wingman.setup.row5.local', premium: 'wingman.setup.row5.premium' },
  { local: 'wingman.setup.row6.local', premium: 'wingman.setup.row6.premium' },
] as const;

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
      <div className={styles.grid}>
        <div className={classNames(styles.cell, styles.left, styles.first, styles.header)}>
          <Cpu size={48} aria-hidden />
          <h2 className={styles.title}>{t('wingman.setup.local.title')}</h2>
          <Badge label={t('wingman.setup.local.badge')} color="var(--good)" />
        </div>
        <div className={classNames(styles.cell, styles.right, styles.first, styles.header)}>
          <Cloud size={48} aria-hidden />
          <h2 className={styles.title}>{t('wingman.setup.premium.title')}</h2>
          <Badge label={t('wingman.setup.premium.badge')} color="var(--accent)" uppercase={false} />
        </div>
        {ROWS.map((row) => (
          <Fragment key={row.local}>
            <div className={classNames(styles.cell, styles.left, styles.row)}>{t(row.local)}</div>
            <div className={classNames(styles.cell, styles.right, styles.row)}>{t(row.premium)}</div>
          </Fragment>
        ))}
        <div className={classNames(styles.cell, styles.left, styles.last, styles.action)}>
          {!localOpen && <Button tone="accent" size="lg" block loading={starting} onClick={() => { void startLocal(); }}>{t('wingman.setup.local.action')}</Button>}
        </div>
        <div className={classNames(styles.cell, styles.right, styles.last, styles.action)}>
          <Button tone="accent" size="lg" block disabled={!premium} loading={starting} onClick={() => { void choosePremium(); }}>
            {premium ? t('wingman.setup.premium.action') : t('wingman.setup.premium.soon')}
          </Button>
        </div>
        {localOpen && (
          <div className={styles.controls}>
            <LocalAssistantControls
              enabled
              serviceOnline={serviceOnline}
              onReadyChange={(ready) => { if (ready) onLocalReady(); }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
