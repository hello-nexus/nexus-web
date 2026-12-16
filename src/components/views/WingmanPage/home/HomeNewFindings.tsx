import { useState } from 'react';
import { Button } from '../../../common/Button/Button';
import { Card } from '../../../common/Card/Card';
import { ConfirmModal } from '../../../common/ConfirmModal/ConfirmModal';
import { HoverTooltip } from '../../../common/HoverTooltip/HoverTooltip';
import { SettingsSection } from '../../../common/SettingsSection/SettingsSection';
import { useTranslation } from '../../../../lib/i18n';
import type { CleanupAction, ScanItem } from '../../../../api/wingmanScan';
import { ClippedText } from '../ClippedText';
import { itemLabel } from '../scan/itemLabel';
import { findingReason } from '../scan/scanReasons';
import { defaultAction } from '../scan/scanUtils';
import { cleanupConfirmCopy } from './cleanupConfirm';
import styles from './Home.module.scss';

interface HomeNewFindingsProps {
  /** The service records what the user has seen; without that the title cannot say "since you last looked". */
  tracked: boolean;
  /** Every new finding the visit has to show, the ones beyond `limit` summarized by a count. */
  items: readonly ScanItem[];
  limit: number;
  nowMs: number;
  /** Keys whose Keep is in flight. */
  busyKeys: ReadonlySet<string>;
  /** A clean-up or scan is running, or the service is not answering: nothing can be started. */
  locked: boolean;
  onKeep: (item: ScanItem) => void;
  onClean: (item: ScanItem, action: CleanupAction) => void;
  onSeeAll?: () => void;
}

/** What the sidebar number refers to: the findings that arrived since the user last looked, each with its reason and its buttons. Names are community text and render as plain nodes. */
export function HomeNewFindings({ tracked, items, limit, nowMs, busyKeys, locked, onKeep, onClean, onSeeAll }: HomeNewFindingsProps) {
  const { t, language } = useTranslation();
  const [confirming, setConfirming] = useState<{ item: ScanItem; action: CleanupAction } | null>(null);
  if (items.length === 0) return null;
  const title = tracked ? t('wingman.home.new.title') : t('wingman.scan.tag.new');
  const shown = items.slice(0, limit);
  const rest = items.length - shown.length;
  const copy = confirming ? cleanupConfirmCopy(confirming.item, confirming.action, t) : null;
  return (
    <SettingsSection
      title={title}
      ariaLabel={title}
      boxClassName={styles.bareBox}
      action={onSeeAll ? <Button size="sm" onClick={onSeeAll}>{t('wingman.home.rec.seeAll')}</Button> : undefined}
    >
      <div className={styles.recBody}>
        <ul className={styles.recs}>
          {shown.map(item => {
            // The service's recommendation is offered only when it recommends one; any other finding gets Keep.
            const action = item.recommended ? defaultAction(item) : null;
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
                  <p className={styles.recReason}>{findingReason(item, t, language, nowMs)}</p>
                  <div className={styles.recActions}>
                    {action && (
                      <Button tone="accent" size="sm" disabled={locked} onClick={() => setConfirming({ item, action })}>
                        {action === 'uninstall' || action === 'remove-store-app' ? t('wingman.scan.action.uninstall') : t(`wingman.scan.cleanup.action.${action}`)}
                      </Button>
                    )}
                    <HoverTooltip body={t('wingman.scan.action.known.hint')}>
                      <Button size="sm" disabled={busyKeys.has(item.key) || locked} onClick={() => onKeep(item)}>{t('wingman.scan.action.known')}</Button>
                    </HoverTooltip>
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
        {rest > 0 && <p className={styles.recMore}>{t('wingman.home.new.more', { count: rest })}</p>}
      </div>
      {copy && confirming && (
        <ConfirmModal
          open={!locked}
          title={copy.title}
          message={copy.message}
          confirmLabel={copy.confirm}
          destructive={copy.destructive}
          onConfirm={() => { const pick = confirming; setConfirming(null); onClean(pick.item, pick.action); }}
          onCancel={() => setConfirming(null)}
        />
      )}
    </SettingsSection>
  );
}
