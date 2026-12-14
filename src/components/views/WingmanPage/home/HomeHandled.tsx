import { useState } from 'react';
import { Bell, BellOff, ChevronDown, ChevronRight, Download, Fan, Lightbulb, Moon, Palette, PlugZap, RotateCcw, ScanSearch, ShieldAlert, ShieldCheck, Sparkles, Thermometer, type LucideIcon } from 'lucide-react';
import { Button } from '../../../common/Button/Button';
import { HoverTooltip } from '../../../common/HoverTooltip/HoverTooltip';
import { SettingsSection } from '../../../common/SettingsSection/SettingsSection';
import { useTranslation } from '../../../../lib/i18n';
import { pluralKey } from '../../../../lib/pluralKey';
import type { Language } from '../../../../lib/settings';
import type { HomeFormat } from '../homeInsights';
import type { HandledCategory, HandledFeedItem } from '../handled';
import styles from './Home.module.scss';

const ICONS: Record<HandledCategory, LucideIcon> = {
  lighting: Lightbulb, idleDim: Moon, conflicts: ShieldAlert, dynamicLighting: Sparkles, rgb: Palette, devices: PlugZap,
  fans: Fan, guard: Thermometer, focus: BellOff, setup: RotateCcw, updates: Download, alerts: Bell, scan: ScanSearch,
};

const COMPACT_ROWS = 3;

interface HomeHandledProps {
  feed: readonly HandledFeedItem[];
  /** Everything handled this week, which can exceed the rows shown. */
  total: number;
  /** The measured clean-up totals as one sentence, or empty when none were measured. */
  reclaimed: string;
  nowMs: number;
  fmt: HomeFormat;
  open: (item: HandledFeedItem) => (() => void) | undefined;
}

/** What was taken care of without being asked: a tally and the latest few things. Nothing renders when there is nothing to say. */
export function HomeHandled({ feed, total, reclaimed, nowMs, fmt, open }: HomeHandledProps) {
  const { t, language } = useTranslation();
  const [all, setAll] = useState(false);
  if (total === 0 && reclaimed === '' && feed.length === 0) return null;
  const shown = all ? feed : feed.slice(0, COMPACT_ROWS);
  const title = t('wingman.home.handled.title');
  return (
    <SettingsSection title={title} ariaLabel={title}>
      <div className={styles.stack}>
      {(total > 0 || reclaimed !== '') && (
      <div className={styles.handledTally}>
        <ShieldCheck className={styles.checkGood} size={20} aria-hidden />
        <div className={styles.handledLines}>
          {total > 0 && <span className={styles.lineText}>{t(pluralKey('wingman.home.handled.hero.week', language as Language, total), { count: fmt.whole(total) })}</span>}
          {reclaimed !== '' && <span className={styles.lineText}>{reclaimed}</span>}
        </div>
      </div>
      )}
      {shown.length > 0 && (
        <ul className={styles.feed}>
          {shown.map(item => {
            const go = open(item);
            const key = item.count === undefined ? item.key : pluralKey(item.key, language as Language, item.count);
            const text = t(key, item.params);
            const full = t(key, item.fullParams);
            const Icon = ICONS[item.category];
            const body = (
              <>
                <Icon size={18} className={styles.feedIcon} aria-hidden />
                <span className={styles.feedText}>{text}</span>
                <span className={styles.feedTime}>{fmt.ago(item.t, nowMs)}</span>
                {go && <ChevronRight size={16} className={styles.chevron} aria-hidden />}
              </>
            );
            const row = go
              ? <button type="button" className={styles.feedRow} aria-label={`${full}, ${fmt.ago(item.t, nowMs)}`} onClick={go}>{body}</button>
              : <div className={styles.feedRow}>{body}</div>;
            return (
              <li key={item.id} className={styles.feedItem}>
                {text === full ? row : <HoverTooltip body={full}>{row}</HoverTooltip>}
              </li>
            );
          })}
        </ul>
      )}
      {feed.length > COMPACT_ROWS && (
        <div>
          <Button size="sm" icon={all ? <ChevronDown size={14} /> : <ChevronRight size={14} />} aria-expanded={all} onClick={() => setAll(a => !a)}>
            {t(all ? 'wingman.home.handled.less' : 'wingman.home.handled.more')}
          </Button>
        </div>
      )}
      </div>
    </SettingsSection>
  );
}
