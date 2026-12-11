import { ArrowLeft, Cpu } from 'lucide-react';
import { WingmanIcon } from '../../icons/WingmanIcon';
import { NexusProBadge } from '../../icons/NexusProBadge';
import classNames from 'classnames';
import { useTranslation } from '../../../lib/i18n';
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import type { WingmanConfigPatch, WingmanStatus } from '../../../api/wingman';
import { Badge } from '../../common/Badge/Badge';
import { Button } from '../../common/Button/Button';
import { LocalAssistantControls } from '../SettingsView/LocalAssistantControls';
import { WingmanLocalModelEffort } from '../SettingsView/WingmanLocalModelEffort';
import { clearWingmanProArrival, clearWingmanProIntent, hasWingmanProArrival } from '../../../lib/wingmanProIntent';
import { premiumProvider } from './premiumProvider';
import styles from './WingmanSetup.module.scss';

interface WingmanSetupProps {
  status: WingmanStatus;
  serviceOnline: boolean;
  /** Turns the Wingman switch on with all permissions when it is off; resolves false on failure. */
  onEnable: () => Promise<boolean>;
  /** Choosing Local: turns Wingman on with every permission and selects the local provider; resolves false on failure. */
  onChooseLocal: () => Promise<boolean>;
  /** Called once a local model is active, so the page re-reads status. */
  onLocalReady: () => void;
  onChooseProvider: (patch: WingmanConfigPatch) => void;
  /** Present when Wingman already works and the user came here to switch: returns to the chat. */
  onCancel?: () => void;
  /** The service reports a local install or download in flight or unfinished: open the local screen straight away. */
  resumeLocal?: boolean;
  /** Shown in place of the Wingman Pro button while it cannot run: the reason and the way to sign in or subscribe. */
  cloudBlocked?: ReactNode;
  /** The account's billing confirms Wingman Pro; the setup never switches it on by itself without this. */
  entitled?: boolean;
  /** Reads the Wingman status again; used while a just-confirmed subscription has not reached the provider yet. */
  onRefreshStatus?: () => Promise<unknown>;
}

const ARRIVAL_RETRY_MS = 2000;
const ARRIVAL_RETRY_MAX = 5;

// One comparison per line; both columns share a grid row so the pairs line up.
const ROWS = [
  { local: 'wingman.setup.row1.local', premium: 'wingman.setup.row1.premium' },
  { local: 'wingman.setup.row2.local', premium: 'wingman.setup.row2.premium' },
  { local: 'wingman.setup.row3.local', premium: 'wingman.setup.row3.premium' },
  { local: 'wingman.setup.local.summary', premium: 'wingman.setup.premium.summary', emphasized: true },
] as const;

/** Shown in place of the stream while no Wingman provider is available. */
export function WingmanSetup({ status, serviceOnline, onEnable, onChooseLocal, onLocalReady, onChooseProvider, onCancel, resumeLocal = false, cloudBlocked, entitled = false, onRefreshStatus }: WingmanSetupProps) {
  const { t } = useTranslation();
  const [localOpen, setLocalOpen] = useState(resumeLocal);
  const [stage, setStage] = useState<'runtime' | 'model' | 'ready'>('runtime');
  useEffect(() => { if (resumeLocal) setLocalOpen(true); }, [resumeLocal]);
  // Coming back to the local screen (a resumed download) must never leave models showing with Wingman off.
  const switchedOff = status.enabled === false;
  useEffect(() => { if (localOpen && switchedOff) void onEnable(); }, [localOpen, switchedOff, onEnable]);
  const premium = premiumProvider(status);
  const [starting, setStarting] = useState(false);

  const startLocal = async () => {
    clearWingmanProIntent();
    setStarting(true);
    const ok = await onChooseLocal();
    setStarting(false);
    if (ok) setLocalOpen(true);
  };

  const choosePremium = async () => {
    if (!premium) return;
    clearWingmanProIntent();
    setStarting(true);
    const ok = await onEnable();
    setStarting(false);
    if (ok) onChooseProvider({ provider: premium.id, model: premium.models[0]?.id });
  };

  // Back from signing in or subscribing with Wingman Pro chosen: switch it on without asking again.
  // Read once into state (a pure read) so a StrictMode remount sees the same answer; leaving drops it.
  const [arrived] = useState(hasWingmanProArrival);
  useEffect(() => clearWingmanProArrival, []);
  const autoRan = useRef(false);
  const autoChoose = arrived && entitled && premium !== null && !localOpen;
  useEffect(() => {
    if (!autoChoose || autoRan.current) return;
    autoRan.current = true;
    void choosePremium();
  }, [autoChoose]); // eslint-disable-line react-hooks/exhaustive-deps

  // The service's billing view can trail the app's by a moment: re-read a few times until the provider shows up.
  const waitingForProvider = arrived && entitled && premium === null && !localOpen;
  useEffect(() => {
    if (!waitingForProvider || !onRefreshStatus) return undefined;
    let attempts = 0;
    const timer = window.setInterval(() => {
      attempts += 1;
      void onRefreshStatus();
      if (attempts >= ARRIVAL_RETRY_MAX) window.clearInterval(timer);
    }, ARRIVAL_RETRY_MS);
    return () => window.clearInterval(timer);
  }, [waitingForProvider, onRefreshStatus]);

  if (localOpen) {
    const steps = [
      { key: 'runtime', label: t('wingman.setup.step.runtime'), hint: t('wingman.setup.step.runtime.hint') },
      { key: 'model', label: t('wingman.setup.step.model'), hint: t('wingman.setup.step.model.hint') },
    ] as const;
    const activeIndex = stage === 'runtime' ? 0 : 1;
    return (
      <div className={styles.setup}>
        <div className={styles.localScreen}>
          <Button size="sm" tone="ghost" icon={<ArrowLeft size={14} />} className={styles.back} onClick={() => setLocalOpen(false)}>
            {t('wingman.setup.back')}
          </Button>
          <div className={styles.localHeader}>
            <Cpu size={48} aria-hidden />
            <h2 className={styles.title}>{t('wingman.mode.local')}</h2>
          </div>
          <p className={styles.intro}>{t('wingman.setup.local.intro')}</p>
          <ol className={styles.steps}>
            {steps.map((step, i) => (
              <li key={step.key} className={classNames(styles.step, i === activeIndex && styles.stepActive, i < activeIndex && styles.stepDone)} aria-current={i === activeIndex ? 'step' : undefined}>
                <span className={styles.stepNumber}>{String(i + 1)}</span>
                <span className={styles.stepText}>
                  <span>{step.label}</span>
                  {i === activeIndex && <span className={styles.stepHint}>{step.hint}</span>}
                </span>
              </li>
            ))}
          </ol>
          <LocalAssistantControls
            enabled
            serviceOnline={serviceOnline}
            sectionTitle={t('settings.ai.local.title')}
            renderExtraRows={(assistant, apply) => (
              <WingmanLocalModelEffort
                assistant={assistant}
                serviceOnline={serviceOnline}
                onStatus={apply}
              />
            )}
            onReadyChange={(ready) => { if (ready) onLocalReady(); }}
            onStageChange={setStage}
          />
        </div>
      </div>
    );
  }

  return (
    <div className={styles.setup}>
      {onCancel && (
        <Button size="sm" tone="ghost" icon={<ArrowLeft size={14} />} className={styles.back} onClick={() => { clearWingmanProIntent(); onCancel(); }}>
          {t('wingman.setup.back')}
        </Button>
      )}
      <div className={styles.grid}>
        <div className={classNames(styles.cell, styles.left, styles.first, styles.header)}>
          <div className={styles.iconPair} aria-hidden>
            <WingmanIcon size={48} />
            <span className={styles.plus}>+</span>
            <Cpu size={48} />
          </div>
          <h2 className={styles.title}>{t('wingman.mode.local')}</h2>
          <Badge label={t('wingman.setup.local.badge')} color="var(--good)" />
        </div>
        <div className={classNames(styles.cell, styles.right, styles.first, styles.header, styles.pro)}>
          <div className={styles.iconPair}>
            <span aria-hidden><WingmanIcon size={48} /></span>
            <span className={styles.plus} aria-hidden>+</span>
            <NexusProBadge height={48} />
          </div>
          <h2 className={styles.title}>{t('wingman.mode.cloud')}</h2>
          <Badge label={t('wingman.setup.premium.badge')} color="var(--accent)" uppercase={false} />
        </div>
        {ROWS.map((row) => (
          <Fragment key={row.local}>
            <div className={classNames(styles.cell, styles.left, styles.row)}>{'emphasized' in row ? <strong>{t(row.local)}</strong> : t(row.local)}</div>
            <div className={classNames(styles.cell, styles.right, styles.row, styles.pro)}>{'emphasized' in row ? <strong>{t(row.premium)}</strong> : t(row.premium)}</div>
          </Fragment>
        ))}
        <div className={classNames(styles.cell, styles.left, styles.last, styles.action)}>
          <Button tone="accent" size="lg" block loading={starting} onClick={() => { void startLocal(); }}>{t('wingman.setup.choose')}</Button>
        </div>
        <div className={classNames(styles.cell, styles.right, styles.last, styles.action, styles.pro)}>
          {premium ? (
            <Button tone="accent" size="lg" block loading={starting} onClick={() => { void choosePremium(); }}>{t('wingman.setup.choose')}</Button>
          ) : cloudBlocked ?? <span className={styles.unavailable} role="status">{t('wingman.setup.premium.unavailable')}</span>}
        </div>
      </div>
    </div>
  );
}
