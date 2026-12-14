import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, Send } from 'lucide-react';
import { Button } from '../../../common/Button/Button';
import { HoverTooltip } from '../../../common/HoverTooltip/HoverTooltip';
import { SettingsSection } from '../../../common/SettingsSection/SettingsSection';
import { TextInput } from '../../../common/TextInput/TextInput';
import { useTranslation } from '../../../../lib/i18n';
import { shortenNameParams, type HomeExample, type HomeExampleGroup } from '../homeSummary';
import styles from './Home.module.scss';

const GROUPS: HomeExampleGroup[] = ['analyze', 'report', 'build', 'tune'];

/** One example as a single-line row. The full sentence is on hover only when the row actually cuts it (or a long name was shortened). */
function ExampleRow({ label, full, disabled, onRun }: { label: string; full: string; disabled: boolean; onRun: () => void }) {
  const textRef = useRef<HTMLSpanElement>(null);
  const [cut, setCut] = useState(false);
  useEffect(() => {
    const el = textRef.current;
    if (!el) return;
    const measure = () => setCut(el.scrollWidth > el.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [label]);
  return (
    <HoverTooltip body={cut || label !== full ? full : undefined}>
      <button type="button" className={styles.example} disabled={disabled} onClick={onRun}>
        <span ref={textRef} className={styles.exampleText}>{label}</span>
        <ChevronRight size={14} className={styles.chevron} aria-hidden />
      </button>
    </HoverTooltip>
  );
}

interface HomeAskProps {
  /** The Wingman Pro blocked state, shown above the box. */
  blocked?: ReactNode;
  disabled: boolean;
  /** The few examples worth showing first, personalized. */
  suggestions: readonly HomeExample[];
  /** Every example, for "More ideas". */
  examples: readonly HomeExample[];
  onRun: (prompt: string, group: HomeExampleGroup) => void;
}

/** A real question box that hands off to the chat, a few ideas under it, and the full list behind a disclosure. */
export function HomeAsk({ blocked, disabled, suggestions, examples, onRun }: HomeAskProps) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [more, setMore] = useState(false);
  const title = t('wingman.scan.action.ask');
  const submit = () => {
    const question = text.trim();
    if (!question || disabled) return;
    setText('');
    onRun(question, 'analyze');
  };
  const row = (e: HomeExample) => (
    <li key={e.id}>
      <ExampleRow label={t(e.key, shortenNameParams(e.params))} full={t(e.key, e.params)} disabled={disabled} onRun={() => onRun(t(e.key, e.params), e.group)} />
    </li>
  );
  return (
    <SettingsSection title={title} ariaLabel={title}>
      {blocked}
      <div className={styles.stack}>
      <div className={styles.askBox}>
        <div className={styles.askInput}>
          <TextInput value={text} placeholder={t('wingman.home.ask.placeholder')} ariaLabel={title} disabled={disabled} onInput={setText} onSubmit={submit} />
        </div>
        <Button tone="accent" icon={<Send size={16} />} disabled={disabled || text.trim() === ''} onClick={submit}>{t('wingman.home.ask.send')}</Button>
      </div>
      <ul className={styles.examples}>{suggestions.map(row)}</ul>
      <div>
        <Button size="sm" icon={more ? <ChevronDown size={14} /> : <ChevronRight size={14} />} aria-expanded={more} onClick={() => setMore(m => !m)}>
          {t(more ? 'wingman.home.ask.less' : 'wingman.home.ask.more')}
        </Button>
      </div>
      {more && GROUPS.map(group => (
        <div key={group} className={styles.group} role="group" aria-label={t(`wingman.home.group.${group}`)}>
          <span className={styles.groupLabel}>{t(`wingman.home.group.${group}`)}</span>
          <ul className={styles.examples}>{examples.filter(e => e.group === group).map(row)}</ul>
        </div>
      ))}
      </div>
    </SettingsSection>
  );
}
