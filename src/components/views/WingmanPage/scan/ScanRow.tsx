import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Check, ChevronDown, ChevronRight, Ellipsis, MessageSquare, Power, Trash2, Undo2 } from 'lucide-react';
import { Badge } from '../../../common/Badge/Badge';
import { Button } from '../../../common/Button/Button';
import { ConfirmModal } from '../../../common/ConfirmModal/ConfirmModal';
import { HoverTooltip } from '../../../common/HoverTooltip/HoverTooltip';
import { Notice } from '../../../common/Notice/Notice';
import { Spinner } from '../../../common/Spinner/Spinner';
import { Popover } from '../../../common/Popover/Popover';
import { useTranslation } from '../../../../lib/i18n';
import { useWingmanAsk } from '../../../../hooks/useWingmanAsk';
import { WingmanIcon } from '../../../icons/WingmanIcon';
import { WingmanMarkdown } from '../WingmanMarkdown';
import type { ScanChange, ScanItem, ScanMarkKind } from '../../../../api/wingmanScan';
import { ClippedText } from '../ClippedText';
import { GameLock } from './CleanupPanel';
import { itemLabel } from './itemLabel';
import { ScanChangeList } from './ScanChanges';
import { specificReasonLines } from './scanReasons';
import { canToggleStartup, canUninstall, flagReasons, formatMemory, rowVerdict } from './scanUtils';
import styles from './Scan.module.scss';

const VERDICT_COLOR: Record<'suspicious' | 'notNeeded' | 'lookAt' | 'new', string> = {
  suspicious: 'var(--bad)',
  notNeeded: 'var(--warn)',
  lookAt: 'var(--warn)',
  new: 'var(--accent)',
};

export interface ScanRowActions {
  mark: (item: ScanItem, mark: ScanMarkKind) => void;
  unmark: (item: ScanItem) => void;
  setStartup: (item: ScanItem, enabled: boolean) => void;
  uninstall: (item: ScanItem) => void;
  /** Opens the main chat; the inline answer already lives in its stream. */
  continueInChat: (item: ScanItem) => void;
}

interface ScanRowProps {
  item: ScanItem;
  changes: readonly ScanChange[];
  names: ReadonlyMap<string, string>;
  nowMs: number;
  busy: boolean;
  /** The item's own uninstaller was launched and has not finished: no second Uninstall. */
  waiting?: boolean;
  /** When the uninstaller was launched, if this page launched it. */
  waitingSince?: number;
  actions: ScanRowActions;
  /** What stands in the way of asking Wingman (its gate or enable prompt); shown in place of an answer. */
  askBlocked?: ReactNode;
  /** Another ask is running, so this row cannot start its own. */
  askBusy?: boolean;
  /** A scan is running, so an item with no explanation yet is still being looked into. */
  checking?: boolean;
  /** Unseen when this visit began: carries the New tag until the next visit. */
  fresh?: boolean;
}

/** One finding: what it is, the facts measured on this PC, and the choices the user has. Names are community text and render as plain nodes. */
export function ScanRow({ item, changes, names, nowMs, busy, waiting, waitingSince, actions, askBlocked, askBusy, checking, fresh }: ScanRowProps) {
  const { t, language } = useTranslation();
  const [open, setOpen] = useState(false);
  const asker = useWingmanAsk();
  const [gateShown, setGateShown] = useState(false);
  const asked = asker.state !== 'idle' || gateShown;
  // Ask follows the chat's rules: a blocked Wingman shows its own gate or enable prompt, and one ask runs at a time.
  const startAsk = () => {
    if (askBlocked) { setGateShown(true); return; }
    void asker.ask(t('wingman.scan.askPrompt', { name: item.name }));
  };
  const [confirm, setConfirm] = useState<'uninstall' | 'startupOff' | null>(null);
  const reasons = flagReasons(item);
  const present = item.status === 'present';
  const memory = (mb: number) => formatMemory(mb, language);
  const retrying = item.explainState === 'pending' && !!item.explainReason && item.explainReason !== 'queued';
  const looking = present && (item.explainState === 'pending' || (item.explainState === undefined && checking));
  const status = item.localClass ? t(`wingman.scan.local.${item.localClass}`) : looking ? t(retrying ? 'wingman.scan.lookupRetry' : 'wingman.scan.looking') : '';
  const label = itemLabel(item, t, status);
  const recommendedLines = specificReasonLines(item, t, language, nowMs);
  const verdict = rowVerdict(item);

  const facts: { id: string; text: string; color?: string }[] = [];
  if (present && item.memMb > 0) facts.push({ id: 'memory', text: t('wingman.scan.fact.memory', { value: memory(item.memMb) }) });
  if (present && item.cpuPct7d > 0) facts.push({ id: 'cpu', text: t('wingman.scan.fact.cpu', { value: `${item.cpuPct7d.toFixed(1)}%` }) });
  if (item.inGameCpuPct !== undefined && item.inGameCpuPct > 0) facts.push({ id: 'gameCpu', text: t('wingman.scan.fact.gameCpu', { value: `${item.inGameCpuPct.toFixed(1)}%` }) });
  if (item.inGameMemMb !== undefined && item.inGameMemMb > 0) facts.push({ id: 'gameMem', text: t('wingman.scan.fact.gameMem', { value: memory(item.inGameMemMb) }) });
  if (item.runsAsSystem) facts.push({ id: 'system', text: t('wingman.scan.fact.system') });
  if (!item.signed) facts.push({ id: 'unsigned', text: t('wingman.scan.fact.unsigned') });
  if (item.orphan) facts.push({ id: 'orphan', text: t('wingman.scan.fact.orphan') });
  if (item.missingFile) facts.push({ id: 'missing', text: t('wingman.scan.fact.missing') });

  const toggleStartup = canToggleStartup(item);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuAnchor = useRef<HTMLSpanElement>(null);
  // Arrow keys move between the menu items; Escape and outside presses close it through the popover.
  const moveInMenu = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
    if (buttons.length === 0) return;
    e.preventDefault();
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === 'ArrowDown' ? (at + 1) % buttons.length : at <= 0 ? buttons.length - 1 : at - 1;
    buttons[next]?.focus();
  };
  const uninstallable = canUninstall(item) && !waiting;
  const runUninstall = () => setConfirm('uninstall');
  const runStartup = () => (item.startupEnabled ? setConfirm('startupOff') : actions.setStartup(item, true));
  const startupLabel = t(item.startupEnabled ? 'wingman.scan.startup.turnOff' : 'wingman.scan.startup.turnOn');
  // The service's recommendation leads when this row can take it; otherwise the most thorough action the row offers.
  const wantsStartup = item.recommended?.action === 'disable-startup' && item.startupEnabled && toggleStartup;
  const primary: 'uninstall' | 'startup' | null = wantsStartup ? 'startup' : uninstallable ? 'uninstall' : toggleStartup ? 'startup' : null;
  const menuItems: { id: string; label: string; icon: ReactNode; run: () => void; hint?: string }[] = [];
  if (primary !== 'uninstall' && uninstallable) menuItems.push({ id: 'uninstall', label: t('wingman.scan.action.uninstall'), icon: <Trash2 size={14} aria-hidden />, run: runUninstall });
  if (primary !== 'startup' && toggleStartup) menuItems.push({ id: 'startup', label: startupLabel, icon: <Power size={14} aria-hidden />, run: runStartup });
  if (present && !item.mark) menuItems.push({ id: 'known', label: t('wingman.scan.action.known'), icon: <Check size={14} aria-hidden />, run: () => actions.mark(item, 'known'), hint: t('wingman.scan.action.known.hint') });
  if (item.mark) menuItems.push({ id: 'unmark', label: t('wingman.scan.action.unmark'), icon: <Undo2 size={14} aria-hidden />, run: () => actions.unmark(item) });
  return (
    <li className={styles.row} aria-label={item.name}>
      <div className={styles.rowHead}>
        <button type="button" className={styles.rowToggle} aria-expanded={open} onClick={() => setOpen(o => !o)}>
          {open ? <ChevronDown size={16} aria-hidden /> : <ChevronRight size={16} aria-hidden />}
          <span className={styles.rowTitles}>
            <ClippedText className={styles.rowName} text={label.title} />
            {label.tech && <ClippedText className={styles.rowTech} text={label.tech} />}
          </span>
          {item.publisher && <span className={styles.rowPublisher}>{item.publisher}</span>}
        </button>
        <div className={styles.badges}>
          {verdict === 'gone' && <Badge label={t('wingman.scan.filter.gone')} />}
          {(fresh || verdict === 'new') && verdict !== 'gone' && <Badge label={t('wingman.scan.tag.new')} color={VERDICT_COLOR.new} />}
          {verdict !== null && verdict !== 'gone' && verdict !== 'new' && (
            <Badge
              label={t(`wingman.scan.verdict.${verdict}`)}
              color={VERDICT_COLOR[verdict]}
              tooltip={reasons.length > 0 ? { body: reasons.map(r => t(`wingman.scan.flag.${r}`)).join('\n') } : undefined}
            />
          )}
          {item.neededByGames && <GameLock />}
          {item.mark && <Badge label={t('wingman.scan.mark.known')} />}
        </div>
      </div>
      <div className={styles.rowBody}>
        {label.detail ? <p className={styles.what}>{label.detail}</p> : <span className={styles.what} />}
        <div className={styles.actions}>
          <Button size="sm" icon={<WingmanIcon size={14} />} disabled={asker.state === 'loading' || (askBusy === true && !askBlocked)} onClick={startAsk}>{t('wingman.scan.action.ask')}</Button>
          {waiting && canUninstall(item) && (
            <span className={styles.startup}><Spinner size={14} />{waitingSince ? t('wingman.scan.uninstall.waitingSince', { time: new Intl.DateTimeFormat(language, { timeStyle: 'short' }).format(new Date(waitingSince)) }) : t('wingman.scan.uninstall.waiting')}</span>
          )}
          {primary === 'uninstall' && (
            <Button size="sm" tone="danger" icon={<Trash2 size={14} />} disabled={busy} onClick={runUninstall}>{t('wingman.scan.action.uninstall')}</Button>
          )}
          {primary === 'startup' && (
            <Button size="sm" icon={<Power size={14} />} disabled={busy} onClick={runStartup}>{startupLabel}</Button>
          )}
          {menuItems.length > 0 && (
            <span ref={menuAnchor} className={styles.moreAnchor}>
              <HoverTooltip body={t('wingman.scan.action.more')}>
                <Button size="sm" icon={<Ellipsis size={14} />} aria-label={t('wingman.scan.action.more')} aria-expanded={menuOpen} onClick={() => setMenuOpen(o => !o)} />
              </HoverTooltip>
              <Popover open={menuOpen} onClose={() => setMenuOpen(false)} anchorRef={menuAnchor} placement="bottom-end" role="menu" ariaLabel={t('wingman.scan.action.more')} portal manageFocus>
                <div className={styles.menu} onKeyDown={moveInMenu}>
                  {menuItems.map(m => (
                    <HoverTooltip key={m.id} body={m.hint}>
                      <button type="button" role="menuitem" className={styles.menuItem} disabled={busy} onClick={() => { setMenuOpen(false); m.run(); }}>
                        {m.icon}{m.label}
                      </button>
                    </HoverTooltip>
                  ))}
                </div>
              </Popover>
            </span>
          )}
        </div>
      </div>
      {recommendedLines.length > 0 && <ul className={styles.facts} aria-label={t('wingman.scan.reasons')}>{recommendedLines.map(r => <li key={r} className={styles.fact}>{r}</li>)}</ul>}
      {item.neededByGames && <p className={styles.note}>{t('wingman.scan.reason.neededByGames')}</p>}
      {asked && (
        <div className={styles.answer} aria-live="polite">
          {gateShown && askBlocked}
          {asker.state === 'loading' && <p className={styles.note}><Spinner size={14} /> {t('wingman.scan.ask.loading')}</p>}
          {asker.state === 'success' && asker.exchange && !asker.exchange.error && asker.exchange.answer && <WingmanMarkdown text={asker.exchange.answer} />}
          {(asker.state === 'success' && (!asker.exchange || !!asker.exchange.error || !asker.exchange.answer)) && <Notice tone="critical" role="alert">{t('wingman.scan.ask.error')}</Notice>}
          {asker.state === 'busy' && <Notice tone="warning" role="alert">{t('wingman.scan.ask.busy')}</Notice>}
          {(asker.state === 'unavailable' || asker.state === 'tooLong' || asker.state === 'error') && <Notice tone="critical" role="alert">{t('wingman.scan.ask.error')}</Notice>}
          {asker.state !== 'loading' && (
            <div className={styles.actions}>
              {asker.state === 'success' && <Button size="sm" icon={<MessageSquare size={14} />} onClick={() => actions.continueInChat(item)}>{t('wingman.scan.ask.continue')}</Button>}
              <Button size="sm" onClick={() => { setGateShown(false); asker.reset(); }}>{t('wingman.scan.ask.dismiss')}</Button>
            </div>
          )}
        </div>
      )}
      {open && (
        <div className={styles.detail}>
          {item.ai?.note && <p className={styles.note}>{item.ai.note}</p>}
          {facts.length > 0 && (
            <ul className={styles.facts} aria-label={t('wingman.scan.facts')}>
              {facts.map(f => <li key={f.id} className={styles.fact}>{f.text}</li>)}
            </ul>
          )}
          {item.sources.length > 0 && (
            <>
              <h4 className={styles.detailTitle}>{t('wingman.scan.detail.sources')}</h4>
              <ul className={styles.sources}>
                {item.sources.map((s, i) => <li key={`${s.kind}:${s.detail}:${i}`}>{`${s.kind}: ${s.detail}`}</li>)}
              </ul>
            </>
          )}
          {item.ai && (
            <p className={styles.note}>
              {`${t('wingman.scan.impact', { level: t(`wingman.scan.impact.${item.ai.gamingImpact}`) })}. ${t(`wingman.scan.safe.${item.ai.safeToRemove}`)}.`}
            </p>
          )}
          <h4 className={styles.detailTitle}>{t('wingman.scan.detail.history')}</h4>
          {changes.length > 0 ? <ScanChangeList changes={changes} names={names} /> : <p className={styles.note}>{t('wingman.scan.detail.noHistory')}</p>}
        </div>
      )}
      <ConfirmModal
        open={confirm === 'uninstall'}
        title={t('wingman.scan.uninstall.title', { name: label.title })}
        message={t('wingman.scan.uninstall.message')}
        confirmLabel={t('wingman.scan.action.uninstall')}
        onConfirm={() => { setConfirm(null); actions.uninstall(item); }}
        onCancel={() => setConfirm(null)}
      />
      <ConfirmModal
        open={confirm === 'startupOff'}
        title={t('wingman.scan.startup.off.title', { name: label.title })}
        message={t('wingman.scan.startup.off.message')}
        confirmLabel={t('wingman.scan.startup.off.confirm')}
        destructive={false}
        onConfirm={() => { setConfirm(null); actions.setStartup(item, false); }}
        onCancel={() => setConfirm(null)}
      />
    </li>
  );
}
