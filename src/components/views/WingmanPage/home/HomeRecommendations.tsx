import { useState } from 'react';
import { HardDrive, MemoryStick, Power, ShieldCheck } from 'lucide-react';
import { Button } from '../../../common/Button/Button';
import { Card } from '../../../common/Card/Card';
import { Notice } from '../../../common/Notice/Notice';
import { ConfirmModal } from '../../../common/ConfirmModal/ConfirmModal';
import { HoverTooltip } from '../../../common/HoverTooltip/HoverTooltip';
import { SettingsSection } from '../../../common/SettingsSection/SettingsSection';
import { useTranslation } from '../../../../lib/i18n';
import type { CleanupAction, ScanItem } from '../../../../api/wingmanScan';
import { ClippedText } from '../ClippedText';
import { GiveStats, type GiveItem } from '../GiveStats';
import { CleanupJobView } from '../scan/CleanupPanel';
import { itemLabel } from '../scan/itemLabel';
import { specificReasonLines } from '../scan/scanReasons';
import { codeLine, defaultAction, formatDisk, formatMemory, giveBack, undoKind } from '../scan/scanUtils';
import type { CleanupRun } from '../scan/useCleanupRun';
import styles from './Home.module.scss';

interface HomeRecommendationsProps {
  items: readonly ScanItem[];
  run: CleanupRun;
  names: ReadonlyMap<string, string>;
  nowMs: number;
  /** Keys whose Keep is in flight. */
  busyKeys: ReadonlySet<string>;
  /** A scan is running: no clean-up may start on a list that is about to change. */
  scanBusy?: boolean;
  /** The service is not answering: the last readings stay, but nothing can be started or kept. */
  readOnly?: boolean;
  onKeep: (item: ScanItem) => void;
  onSeeAll?: () => void;
  /** What cleaning up all of it gives back, or what the finished clean-up freed. */
  gives?: readonly GiveItem[];
  givesLabel?: string;
  /** The undo reassurance under the title. */
  undoText?: string | null;
  /** Leave a finished or lost clean-up and read the findings again. */
  onCloseJob: () => void;
}

/** The first few things worth cleaning up, each with its one button: the same confirm, restore point and job as the Scan tab. App names are community text and render as plain nodes. */
export function HomeRecommendations({ items, run, names, nowMs, busyKeys, scanBusy = false, readOnly = false, gives = [], givesLabel = '', undoText = null, onKeep, onSeeAll, onCloseJob }: HomeRecommendationsProps) {
  const { t, language } = useTranslation();
  const [confirming, setConfirming] = useState<{ item: ScanItem; action: CleanupAction } | null>(null);
  const jobShown = run.job !== null || run.lost;
  if (items.length === 0 && !jobShown) return null;

  const title = t(jobShown ? 'wingman.home.rec.result' : 'wingman.home.rec.title');
  const locked = run.active || scanBusy || readOnly;
  const confirmCopy = (item: ScanItem, action: CleanupAction) => {
    const undo = undoKind([action]);
    const name = itemLabel(item, t).title;
    if (action === 'disable-startup') return { title: t('wingman.scan.startup.off.title', { name }), message: t('wingman.scan.startup.off.message'), confirm: t('wingman.scan.startup.off.confirm'), destructive: false };
    if (action === 'stop') return { title: t('wingman.home.rec.stop.title', { name }), message: t('wingman.home.rec.stop.message'), confirm: t('wingman.scan.cleanup.action.stop'), destructive: false };
    return { title: t('wingman.scan.uninstall.title', { name }), message: undo === 'restore' ? t('wingman.undo.restore') : '', confirm: t('wingman.scan.action.uninstall'), destructive: true };
  };
  const copy = confirming ? confirmCopy(confirming.item, confirming.action) : null;

  return (
    <SettingsSection
      title={title}
      ariaLabel={title}
      boxClassName={styles.bareBox}
      action={onSeeAll && !jobShown ? <Button size="sm" onClick={onSeeAll}>{t('wingman.home.rec.seeAll')}</Button> : undefined}
    >
      <div className={styles.recBody}>
        {(jobShown || undoText || gives.length > 0) && (
          <Card className={styles.recIntro}>
            {gives.length > 0 && <><p className={styles.recGivesTitle}>{givesLabel}</p><GiveStats flat items={gives} ariaLabel={givesLabel} /></>}
            {undoText && <p className={styles.recUndo}><ShieldCheck size={16} aria-hidden />{undoText}</p>}
            {jobShown && <CleanupJobView run={run} names={names} onClose={onCloseJob} />}
          </Card>
        )}
        {run.startFailed && !jobShown && (
          <Notice tone="critical" role="alert">{run.startCode ? codeLine(run.startCode, t) : t('wingman.scan.cleanup.startFailed')}</Notice>
        )}
        {!jobShown && (
          <ul className={styles.recs}>
            {items.map(item => {
              const action = defaultAction(item)!;
              const give = giveBack(item, action);
              const reasons = specificReasonLines(item, t, language, nowMs).slice(0, 2);
              const label = itemLabel(item, t);
              return (
                <li key={item.key} className={styles.recItem}>
                  <Card compact className={styles.rec} ariaLabel={item.name}>
                    <div className={styles.recHead}>
                      <ClippedText className={styles.recName} text={label.title} lines={2} />
                      {label.tech && <ClippedText className={styles.recPublisher} text={label.tech} />}
                      {item.publisher && !label.tech && <span className={styles.recPublisher}>{item.publisher}</span>}
                    </div>
                    {label.detail && <p className={styles.recText}>{label.detail}</p>}
                    {reasons.map(r => <p key={r} className={styles.recReason}>{r}</p>)}
                    {(give.memMb > 0 || give.diskMb > 0 || give.startup) && (
                      <ul className={styles.recGives} aria-label={t('wingman.home.rec.gives')}>
                        {give.memMb > 0 && <li className={styles.recGive}><MemoryStick size={14} aria-hidden />{t('wingman.home.rec.give.mem', { value: formatMemory(give.memMb, language) })}</li>}
                        {give.diskMb > 0 && <li className={styles.recGive}><HardDrive size={14} aria-hidden />{t('wingman.home.rec.give.disk', { value: formatDisk(give.diskMb, language) })}</li>}
                        {give.startup && <li className={styles.recGive}><Power size={14} aria-hidden />{t('wingman.home.rec.give.startup')}</li>}
                      </ul>
                    )}
                    <div className={styles.recActions}>
                      <Button tone="accent" size="sm" disabled={locked} onClick={() => setConfirming({ item, action })}>
                        {action === 'uninstall' || action === 'remove-store-app' ? t('wingman.scan.action.uninstall') : t(`wingman.scan.cleanup.action.${action}`)}
                      </Button>
                      <HoverTooltip body={t('wingman.scan.action.known.hint')}>
                        <Button size="sm" disabled={busyKeys.has(item.key) || locked} onClick={() => onKeep(item)}>{t('wingman.scan.action.known')}</Button>
                      </HoverTooltip>
                    </div>
                  </Card>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {copy && confirming && (
        <ConfirmModal
          open={!locked}
          title={copy.title}
          message={copy.message}
          confirmLabel={copy.confirm}
          destructive={copy.destructive}
          onConfirm={() => { const pick = confirming; setConfirming(null); run.start([{ key: pick.item.key, action: pick.action }]); }}
          onCancel={() => setConfirming(null)}
        />
      )}
    </SettingsSection>
  );
}
