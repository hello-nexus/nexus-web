import classNames from 'classnames';
import type { KeyboardEvent, ReactNode } from 'react';
import { BrushCleaning, HardDrive, MemoryStick, Power, ScanSearch, ShieldCheck } from 'lucide-react';
import { Button } from '../../common/Button/Button';
import { Spinner } from '../../common/Spinner/Spinner';
import { useTranslation } from '../../../lib/i18n';
import { pluralKey } from '../../../lib/pluralKey';
import type { Language } from '../../../lib/settings';
import { WingmanIcon } from '../../icons/WingmanIcon';
import { GiveStats, type GiveItem } from './GiveStats';
import type { HeroModel } from './heroModel';
import { formatDisk, formatMemory } from './scan/scanUtils';
import styles from './StatusHero.module.scss';

/** The give-back stats of a clean-up, formatted for the locale. */
export function giveItems(gives: HeroModel['gives'], language: string, t: (key: string) => string): GiveItem[] {
  return gives.map(g => {
    if (g.id === 'mem') return { id: g.id, icon: <MemoryStick size={16} />, value: formatMemory(g.value, language), label: t('wingman.hero.gives.mem') };
    if (g.id === 'disk') return { id: g.id, icon: <HardDrive size={16} />, value: formatDisk(g.value, language), label: t('wingman.hero.gives.disk') };
    return { id: g.id, icon: <Power size={16} />, value: new Intl.NumberFormat(language).format(g.value), label: t(pluralKey('wingman.hero.gives.startup', language as Language, g.value)) };
  });
}

const BUSY_KINDS: readonly string[] = ['loading', 'checking', 'cleaning', 'looking'];
/** The kinds that offer the quiet "Check again" on the Scan tab: a settled verdict, not a state the check cannot improve. */
const SETTLED_KINDS: readonly string[] = ['attention', 'watch', 'clear', 'cleaned', 'cleanedPartial', 'looking'];

interface StatusHeroProps {
  model: HeroModel;
  /** Tighter spacing for the Scan tab, which has its own list under it. */
  compact?: boolean;
  /** Relative "5 minutes ago" text for the last check. */
  ago: (ms: number) => string;
  /** Opens the clean-up. */
  onCleanup?: () => void;
  /** Starts a check: the one action of a PC never checked, and the quiet "Check again" elsewhere. */
  onCheck?: () => void;
  checking?: boolean;
  /** Reads the findings again after a failed read. */
  onRetry?: () => void;
  /** Opens the first thing worth a look. */
  onLook?: () => void;
  /** Makes the whole hero one target; only used when the hero holds no button. */
  onActivate?: () => void;
  /** Extra text under the verdict (the Scan tab's one summary line). */
  children?: ReactNode;
  /** The relative "Last checked" line; the Scan tab words its own. */
  showChecked?: boolean;
}

/** The verdict on this PC with the state color and the Wingman mark: what Wingman found, what it gives back, and the one next step. */
export function StatusHero({ model, compact, ago, onCleanup, onCheck, checking, onRetry, onLook, onActivate, children, showChecked = true }: StatusHeroProps) {
  const { t, language } = useTranslation();
  const lang = language as Language;
  const fmt = new Intl.NumberFormat(language);
  const percent = model.progress !== null ? new Intl.NumberFormat(language, { style: 'percent', maximumFractionDigits: 0 }).format(model.progress) : null;

  let title: string;
  let sub: string | null = null;
  switch (model.kind) {
    case 'attention':
      title = t(pluralKey(model.impact ? 'wingman.hero.attention.title' : 'wingman.hero.attention.generic', lang, model.count), { count: fmt.format(model.count) });
      break;
    case 'watch':
      title = t(pluralKey('wingman.hero.watch.title', lang, model.count), { count: fmt.format(model.count) });
      sub = t('wingman.hero.watch.sub');
      break;
    case 'loading':
      title = t('wingman.hero.loading.title');
      break;
    case 'offline':
      title = t('wingman.hero.offline.title');
      sub = t('wingman.hero.offline.sub');
      break;
    case 'failed':
      title = t('wingman.hero.failed.title');
      sub = t('wingman.hero.failed.sub');
      break;
    case 'locked':
      title = t('wingman.hero.locked.title');
      sub = t('wingman.hero.locked.sub');
      break;
    case 'looking':
      title = t('wingman.hero.looking.title');
      sub = t('wingman.hero.looking.sub');
      break;
    case 'cleanedPartial':
      title = t('wingman.scan.cleanup.result.partial', { done: fmt.format(model.count), failed: fmt.format(model.failed) });
      sub = t('wingman.scan.cleanup.result.failedNext');
      break;
    case 'clear':
      title = t(model.scoped ? 'wingman.hero.clear.scopedTitle' : 'wingman.hero.clear.title');
      sub = model.checkedMs !== null ? t(pluralKey('wingman.hero.clear.sub', lang, model.count), { count: fmt.format(model.count) }) : t('wingman.hero.clear.subOther');
      break;
    case 'checking':
      title = t('wingman.hero.checking.title');
      sub = percent ? t('wingman.hero.checking.progress', { percent }) : t('wingman.hero.checking.sub');
      break;
    case 'cleaning':
      title = t('wingman.hero.cleaning.title');
      sub = t(model.removal ? 'wingman.hero.cleaning.subRemoval' : 'wingman.hero.cleaning.sub');
      break;
    case 'cleaned':
      title = t('wingman.hero.cleaned.title');
      sub = model.gives.length === 0 ? t('wingman.hero.cleaned.none') : null;
      break;
    case 'never':
      title = t('wingman.hero.never.title');
      sub = t('wingman.hero.never.sub');
      break;
    default:
      return null;
  }

  const gives = model.kind === 'attention' || model.kind === 'cleaned' || model.kind === 'cleanedPartial' ? giveItems(model.gives, language, t) : [];
  const buttons: ReactNode[] = [];
  if (model.kind === 'attention' && onCleanup) {
    buttons.push(<Button key="cleanup" tone="accent" icon={<BrushCleaning size={16} />} onClick={onCleanup}>{t('wingman.hero.cleanup')}</Button>);
  }
  if (model.kind === 'watch' && onLook) {
    buttons.push(<Button key="look" tone="accent" onClick={onLook}>{t('wingman.hero.watch.button')}</Button>);
  }
  if (model.kind === 'never' && onCheck) {
    buttons.push(<Button key="check" tone="accent" icon={<ScanSearch size={16} />} loading={checking} onClick={onCheck}>{t('wingman.hero.never.button')}</Button>);
  }
  if (model.kind === 'failed' && onRetry) {
    buttons.push(<Button key="retry" tone="accent" onClick={onRetry}>{t('wingman.scan.retry')}</Button>);
  }
  if (compact && onCheck && SETTLED_KINDS.includes(model.kind)) {
    buttons.push(<Button key="again" icon={<ScanSearch size={14} />} loading={checking} onClick={onCheck}>{t('wingman.hero.again')}</Button>);
  }

  const whole = buttons.length === 0 && onActivate !== undefined;
  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onActivate?.(); }
  };
  return (
    <section
      className={classNames(styles.hero, styles[model.tone], compact && styles.compact, whole && styles.link)}
      aria-label={title}
      role={whole ? 'button' : undefined}
      tabIndex={whole ? 0 : undefined}
      onClick={whole ? onActivate : undefined}
      onKeyDown={whole ? onKey : undefined}
    >
      <span className={styles.mark} aria-hidden>
        {BUSY_KINDS.includes(model.kind) ? <Spinner size={28} /> : <WingmanIcon size={30} />}
      </span>
      <div className={styles.body}>
        <h2 className={styles.title}>{title}</h2>
        {sub && <p className={styles.sub}>{sub}</p>}
        {gives.length > 0 && (
          <>
            <p className={styles.givesTitle}>{t(model.kind === 'cleaned' || model.kind === 'cleanedPartial' ? 'wingman.hero.cleaned.gives' : 'wingman.hero.gives.title')}</p>
            <GiveStats items={gives} ariaLabel={t('wingman.hero.gives.title')} />
          </>
        )}
        {model.kind === 'attention' && model.undo && (
          <p className={styles.undo}>
            <ShieldCheck size={16} aria-hidden />
            {t(model.undo === 'restore' ? 'wingman.undo.restore' : 'wingman.undo.startup')}
          </p>
        )}
        {children}
        {showChecked && model.checkedMs !== null && !BUSY_KINDS.includes(model.kind) && model.kind !== 'locked' && <p className={styles.checked}>{t('wingman.hero.checked', { when: ago(model.checkedMs) })}</p>}
      </div>
      {buttons.length > 0 && <div className={styles.actions}>{buttons}</div>}
    </section>
  );
}
