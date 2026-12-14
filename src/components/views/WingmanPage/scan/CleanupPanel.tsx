import { useMemo, useState } from 'react';
import { Lock } from 'lucide-react';
import { Button } from '../../../common/Button/Button';
import { Checkbox } from '../../../common/Checkbox/Checkbox';
import { ConfirmModal } from '../../../common/ConfirmModal/ConfirmModal';
import { HoverTooltip } from '../../../common/HoverTooltip/HoverTooltip';
import { Notice } from '../../../common/Notice/Notice';
import { Select } from '../../../common/Select/Select';
import { Spinner } from '../../../common/Spinner/Spinner';
import { useTranslation } from '../../../../lib/i18n';
import { pluralKey } from '../../../../lib/pluralKey';
import type { Language } from '../../../../lib/settings';
import type { CleanupAction, CleanupActionState, ScanItem } from '../../../../api/wingmanScan';
import { ClippedText } from '../ClippedText';
import { itemLabel } from './itemLabel';
import { specificReasonLines } from './scanReasons';
import {
  availableActions, cleanupCandidates, codeLine, defaultAction, groupCandidates, isPreselected, REMOVE_ACTIONS, undoKind,
} from './scanUtils';
import { jobFinished, type CleanupRun } from './useCleanupRun';
import styles from './Scan.module.scss';

interface CleanupJobViewProps {
  run: CleanupRun;
  names: ReadonlyMap<string, string>;
  /** Leave the job (finished or lost) and read the findings again. */
  onClose: () => void;
  /** The caller's own header already states the counts and what to do next. */
  hideSummary?: boolean;
}

/** Progress, then the measured result, of the tab's one clean-up job. */
export function CleanupJobView({ run, names, onClose, hideSummary = false }: CleanupJobViewProps) {
  const { t, language } = useTranslation();
  const job = run.job;
  if (run.lost) {
    return (
      <div className={styles.findings}>
        <Notice tone="warning" role="alert">{t('wingman.scan.cleanup.lost')}</Notice>
        <div className={styles.actions}><Button size="sm" onClick={onClose}>{t('wingman.scan.cleanup.close')}</Button></div>
      </div>
    );
  }
  if (!job) return null;
  const finished = jobFinished(job);
  const count = (status: string) => job.actions.filter(a => a.status === status).length;
  // A finished job with removals left waiting means Windows could not make the restore point first.
  const blocked = finished && job.restorePoint?.created === false
    ? job.actions.filter(a => a.status === 'needs-user' && REMOVE_ACTIONS.includes(a.action))
    : [];
  const nameOf = (a: CleanupActionState) => names.get(a.key) || a.name || a.key;
  return (
    <div className={styles.findings}>
      {run.startFailed && <Notice tone="critical" role="alert">{run.startCode ? codeLine(run.startCode, t) : t('wingman.scan.cleanup.startFailed')}</Notice>}
      {finished && (
        <div className={styles.result}>
          {count('failed') === 0 && count('done') > 0 && <h3 className={styles.resultTitle}>{t(pluralKey('wingman.scan.cleanup.result.allDone', language as Language, count('done')), { count: count('done') })}</h3>}
          {count('failed') > 0 && !hideSummary && <h3 className={styles.resultTitle}>{t('wingman.scan.cleanup.result.partial', { done: count('done'), failed: count('failed') })}</h3>}
          {count('failed') > 0 && !hideSummary && <p className={styles.note}>{t('wingman.scan.cleanup.result.failedNext')}</p>}
          {count('needs-user') > 0 && <p className={styles.note}>{t('wingman.scan.cleanup.result.needsUser', { count: count('needs-user') })}</p>}
        </div>
      )}
      {!finished && <h3 className={styles.detailTitle}>{t('wingman.scan.cleanup.running')}</h3>}
      <ul className={styles.list}>
        {job.actions.map(a => (
          <li key={`${a.key}:${a.action}`} className={styles.row} aria-label={nameOf(a)}>
            <div className={styles.rowHead}>
              <ClippedText className={styles.rowName} text={nameOf(a)} />
              {a.status !== 'done' && <span className={styles.rowPublisher}>{t(`wingman.scan.cleanup.action.${a.action}`)}</span>}
              <span className={styles.badges}>
                {a.status === 'running' && <Spinner size={14} />}
                <span className={styles.fact}>{t(a.status === 'done' ? `wingman.scan.cleanup.did.${a.action}` : `wingman.scan.cleanup.status.${a.status}`)}</span>
              </span>
            </div>
            {a.status === 'needs-user' && !blocked.includes(a) && <p className={styles.note}>{t('wingman.scan.cleanup.needsUser')}</p>}
            {a.status === 'failed' && <p className={styles.note}>{codeLine(a.code, t)}</p>}
            {a.status === 'done' && a.code === 'startup-partial' && <p className={styles.note}>{codeLine(a.code, t)}</p>}
          </li>
        ))}
      </ul>
      {blocked.length > 0 && (
        <Notice
          tone="warning"
          role="alert"
          actions={<Button size="sm" onClick={() => run.start(blocked.map(a => ({ key: a.key, action: a.action })), true)} disabled={run.active}>{t('wingman.scan.cleanup.restoreFailed.continue')}</Button>}
        >
          {t('wingman.scan.cleanup.restoreFailed.message')}
        </Notice>
      )}
      {finished && (
        <div className={styles.actions}><Button size="sm" tone="accent" onClick={onClose}>{t('wingman.scan.cleanup.close')}</Button></div>
      )}
    </div>
  );
}

interface CleanupPanelProps {
  items: readonly ScanItem[];
  run: CleanupRun;
  /** The first-scan report: its skip button reads Not now. */
  firstScan: boolean;
  nowMs: number;
  /** Mark an item as fine so Wingman stops bringing it up. */
  onKeep: (item: ScanItem) => void;
  /** A scan is running: the list is about to change, so nothing may start or be kept. */
  scanBusy?: boolean;
  /** Leave the report or panel without cleaning. */
  onSkip: () => void;
}

/** Pick what to remove and confirm exactly what will happen. Never offered while a job is active. */
export function CleanupPanel({ items, run, firstScan, nowMs, onKeep, scanBusy = false, onSkip }: CleanupPanelProps) {
  const { t, language } = useTranslation();
  // Only what is present and unmarked in the current findings can be sent, whatever the ticks say.
  const candidates = useMemo(() => cleanupCandidates(items).filter(i => i.status === 'present' && !i.mark), [items]);
  const groups = useMemo(() => groupCandidates(candidates), [candidates]);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set(candidates.filter(isPreselected).map(i => i.key)));
  const [chosen, setChosen] = useState<Readonly<Record<string, CleanupAction>>>({});
  const [confirming, setConfirming] = useState(false);

  const locked = run.active || scanBusy;
  const actionOf = (item: ScanItem): CleanupAction => chosen[item.key] ?? defaultAction(item)!;
  const picks = candidates.filter(i => selected.has(i.key)).map(item => ({ item, action: actionOf(item) }));
  const toggle = (key: string, on: boolean) => setSelected(prev => { const next = new Set(prev); if (on) next.add(key); else next.delete(key); return next; });
  const actionLabel = (a: CleanupAction) => t(`wingman.scan.cleanup.action.${a}`);
  const undo = undoKind(picks.map(p => p.action));
  const undoNote = undo === 'restore' ? t('wingman.undo.restore') : undo === 'startup' ? t('wingman.undo.startup') : undefined;

  return (
    <div className={styles.findings}>
      {run.startFailed && <Notice tone="critical" role="alert">{run.startCode ? codeLine(run.startCode, t) : t('wingman.scan.cleanup.startFailed')}</Notice>}
      {groups.map(group => (
        <section key={group.category} className={styles.findings} aria-label={t(`wingman.scan.category.${group.category}`)}>
          <h3 className={styles.detailTitle}>{t(`wingman.scan.category.${group.category}`)}</h3>
          <ul className={styles.list}>
            {group.items.map(item => {
              const actions = availableActions(item);
              const reasons = specificReasonLines(item, t, language, nowMs);
              const label = itemLabel(item, t);
              return (
                <li key={item.key} className={styles.row} aria-label={item.name}>
                  <div className={styles.rowHead}>
                    <Checkbox
                      checked={selected.has(item.key)}
                      onChange={on => toggle(item.key, on)}
                      label={(
                        <span className={styles.rowTitles}>
                          <ClippedText className={styles.rowName} text={label.title} />
                          {label.tech && <ClippedText className={styles.rowTech} text={label.tech} />}
                        </span>
                      )}
                    />
                    <div className={styles.rowControls}>
                      <HoverTooltip body={t('wingman.scan.action.known.hint')}>
                        <Button size="sm" disabled={locked} onClick={() => { toggle(item.key, false); onKeep(item); }}>{t('wingman.scan.action.known')}</Button>
                      </HoverTooltip>
                      <Select
                        value={actionOf(item)}
                        onChange={value => setChosen(prev => ({ ...prev, [item.key]: value as CleanupAction }))}
                        ariaLabel={t('wingman.scan.cleanup.actionFor', { name: item.name })}
                        options={actions.map(a => ({ value: a, label: actionLabel(a) }))}
                      />
                    </div>
                  </div>
                  {label.detail && <p className={styles.what}>{label.detail}</p>}
                  {reasons.length > 0 && <ul className={styles.facts}>{reasons.map(r => <li key={r} className={styles.fact}>{r}</li>)}</ul>}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <div className={`${styles.actions} ${styles.stickyBar}`}>
        <Button size="sm" tone="accent" disabled={picks.length === 0 || locked} onClick={() => setConfirming(true)}>
          {t('wingman.scan.cleanup.button', { count: picks.length })}
        </Button>
        <Button size="sm" onClick={onSkip}>{t(firstScan ? 'wingman.scan.first.skip' : 'confirm.cancel')}</Button>
      </div>
      <ConfirmModal
        open={confirming && !locked}
        title={t(pluralKey(picks.every(p => REMOVE_ACTIONS.includes(p.action)) ? 'wingman.scan.cleanup.confirm.titleRemove' : 'wingman.scan.cleanup.confirm.title', language as Language, picks.length), { count: picks.length })}
        message={t('wingman.scan.cleanup.confirm.message')}
        bullets={picks.map(p => t('wingman.scan.cleanup.confirm.line', { action: actionLabel(p.action), name: itemLabel(p.item, t).title }))}
        note={undoNote}
        confirmLabel={t('wingman.scan.cleanup.confirm.ok')}
        size="wide"
        onConfirm={() => { setConfirming(false); run.start(picks.map(p => ({ key: p.item.key, action: p.action }))); }}
        onCancel={() => setConfirming(false)}
      />
    </div>
  );
}

/** The lock shown on a row a game needs: protective, with no removal offered. */
export function GameLock() {
  const { t } = useTranslation();
  return (
    <HoverTooltip body={t('wingman.scan.reason.neededByGames')}>
      <span className={styles.lock} role="img" aria-label={t('wingman.scan.reason.neededByGames')} tabIndex={0}><Lock size={14} /></span>
    </HoverTooltip>
  );
}
