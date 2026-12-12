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
import type { CleanupAction, ScanItem } from '../../../../api/wingmanScan';
import { reasonLines } from './scanReasons';
import {
  availableActions, cleanupCandidates, cleanupTotals, defaultAction, groupCandidates, isPreselected, formatMemory,
} from './scanUtils';
import { jobFinished, useCleanupRun } from './useCleanupRun';
import styles from './Scan.module.scss';

interface CleanupPanelProps {
  items: readonly ScanItem[];
  /** The first-scan report: a headline over the totals and a way to skip it. */
  firstScan: boolean;
  nowMs: number;
  /** After a batch, or when the user leaves without one: read the findings again. */
  onDone: () => void;
  /** Leave the report or panel without cleaning. */
  onSkip: () => void;
}

/** Pick what to remove, see exactly what will happen, run it item by item, and read the measured result. */
export function CleanupPanel({ items, firstScan, nowMs, onDone, onSkip }: CleanupPanelProps) {
  const { t, language } = useTranslation();
  const candidates = useMemo(() => cleanupCandidates(items), [items]);
  const groups = useMemo(() => groupCandidates(candidates), [candidates]);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set(candidates.filter(isPreselected).map(i => i.key)));
  const [chosen, setChosen] = useState<Readonly<Record<string, CleanupAction>>>({});
  const [confirming, setConfirming] = useState(false);
  const run = useCleanupRun();
  const byKey = useMemo(() => new Map(items.map(i => [i.key, i])), [items]);

  const actionOf = (item: ScanItem): CleanupAction => chosen[item.key] ?? defaultAction(item)!;
  const picks = candidates.filter(i => selected.has(i.key)).map(item => ({ item, action: actionOf(item) }));
  const recommended = candidates.filter(isPreselected);
  const totals = cleanupTotals(recommended.map(item => ({ item, action: actionOf(item) })));
  const mem = (mb: number) => formatMemory(mb, language);
  const toggle = (key: string, on: boolean) => setSelected(prev => { const next = new Set(prev); if (on) next.add(key); else next.delete(key); return next; });
  const actionLabel = (a: CleanupAction) => t(`wingman.scan.cleanup.action.${a}`);

  if (run.job) {
    const finished = jobFinished(run.job);
    const done = run.job.actions.filter(a => a.status === 'done').length;
    const failed = run.job.actions.filter(a => a.status === 'failed').length;
    const freedMem = run.job.actions.reduce((n, a) => n + (a.freedMemMb ?? 0), 0);
    const freedDisk = run.job.actions.reduce((n, a) => n + (a.freedDiskMb ?? 0), 0);
    return (
      <div className={styles.findings}>
        <h3 className={styles.detailTitle}>{t(finished ? 'wingman.scan.cleanup.result.title' : 'wingman.scan.cleanup.running')}</h3>
        <ul className={styles.list}>
          {run.job.actions.map(a => (
            <li key={`${a.key}:${a.action}`} className={styles.row} aria-label={byKey.get(a.key)?.name ?? a.key}>
              <div className={styles.rowHead}>
                <span className={styles.rowName}>{byKey.get(a.key)?.name ?? a.key}</span>
                <span className={styles.rowPublisher}>{actionLabel(a.action)}</span>
                <span className={styles.badges}>
                  {a.status === 'running' && <Spinner size={14} />}
                  <span className={styles.fact}>{t(`wingman.scan.cleanup.status.${a.status}`)}</span>
                </span>
              </div>
              {a.status === 'needs-user' && <p className={styles.note}>{t('wingman.scan.cleanup.needsUser')}</p>}
              {a.status === 'failed' && a.message && <p className={styles.note}>{a.message}</p>}
            </li>
          ))}
        </ul>
        {finished && (
          <>
            <p className={styles.lastScan}>{t('wingman.scan.cleanup.result.summary', { done, failed })}</p>
            <p className={styles.note}>
              {freedMem > 0 || freedDisk > 0
                ? [freedMem > 0 ? t('wingman.scan.cleanup.result.freedMem', { mem: mem(freedMem) }) : '', freedDisk > 0 ? t('wingman.scan.cleanup.result.freedDisk', { disk: mem(freedDisk) }) : ''].filter(Boolean).join(' ')
                : t('wingman.scan.cleanup.result.none')}
            </p>
            <div className={styles.actions}><Button size="sm" tone="accent" onClick={onDone}>{t('wingman.scan.cleanup.close')}</Button></div>
          </>
        )}
      </div>
    );
  }

  return (
    <div className={styles.findings}>
      {firstScan && (
        <div className={styles.header}>
          <p className={styles.lastScan}>{candidates.length > 0 ? t('wingman.scan.first.headline', { count: recommended.length }) : t('wingman.scan.first.nothing')}</p>
          {recommended.length > 0 && (
            <p className={styles.note}>
              {totals.diskKnown
                ? t('wingman.scan.first.estimate', { mem: mem(totals.memMb), disk: mem(totals.diskMb), startup: totals.startupItems })
                : t('wingman.scan.first.estimateNoDisk', { mem: mem(totals.memMb), startup: totals.startupItems })}
            </p>
          )}
        </div>
      )}
      {run.startFailed && <Notice tone="critical" role="alert">{t('wingman.scan.cleanup.startFailed')}</Notice>}
      {groups.map(group => (
        <section key={group.category} className={styles.findings} aria-label={t(`wingman.scan.category.${group.category}`)}>
          <h3 className={styles.detailTitle}>{t(`wingman.scan.category.${group.category}`)}</h3>
          <ul className={styles.list}>
            {group.items.map(item => {
              const actions = availableActions(item);
              const reasons = reasonLines(item, t, language, nowMs);
              return (
                <li key={item.key} className={styles.row} aria-label={item.name}>
                  <div className={styles.rowHead}>
                    <Checkbox
                      checked={selected.has(item.key)}
                      onChange={on => toggle(item.key, on)}
                      label={<span className={styles.rowName}>{item.name}</span>}
                    />
                    <Select
                      value={actionOf(item)}
                      onChange={value => setChosen(prev => ({ ...prev, [item.key]: value as CleanupAction }))}
                      ariaLabel={t('wingman.scan.cleanup.actionFor', { name: item.name })}
                      options={actions.map(a => ({ value: a, label: actionLabel(a) }))}
                    />
                  </div>
                  <p className={styles.what}>{item.ai?.what ?? item.publisher}</p>
                  {reasons.length > 0 && <ul className={styles.facts}>{reasons.map(r => <li key={r} className={styles.fact}>{r}</li>)}</ul>}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <div className={styles.actions}>
        <Button size="sm" tone="accent" disabled={picks.length === 0 || run.starting} onClick={() => setConfirming(true)}>
          {t('wingman.scan.cleanup.button', { count: picks.length })}
        </Button>
        <Button size="sm" onClick={onSkip}>{t(firstScan ? 'wingman.scan.first.skip' : 'confirm.cancel')}</Button>
      </div>
      <ConfirmModal
        open={confirming}
        title={t('wingman.scan.cleanup.confirm.title', { count: picks.length })}
        message={t('wingman.scan.cleanup.confirm.message')}
        bullets={picks.map(p => t('wingman.scan.cleanup.confirm.line', { action: actionLabel(p.action), name: p.item.name }))}
        note={t('wingman.scan.cleanup.confirm.restore')}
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
