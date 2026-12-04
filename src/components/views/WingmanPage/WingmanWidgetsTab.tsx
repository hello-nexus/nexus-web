import { useEffect, useMemo, useReducer, useState } from 'react';
import classNames from 'classnames';
import { Plus, Trash2 } from 'lucide-react';
import { useTranslation } from '../../../lib/i18n';
import { useWingmanWidgets } from '../../../hooks/useWingmanWidgets';
import { useTopicCallback } from '../../../hooks/useMultiplexSocket';
import { APPS_CHANGED_TOPIC } from '../../../api/store';
import { reloadMarketplaceApps } from '../../../widgets/marketplaceRegistry';
import { createUuid } from '../../../lib/uuid';
import type { WingmanWidget } from '../../../api/wingmanWidgets';
import type { WingmanExchange } from '../../../api/wingman';
import type { PanelWidgetSize } from '../../../panel/types';
import { enqueuePlacement, pendingPlacements, subscribePlacements } from '../../../panel/engine/wingmanPlacementQueue';
import { Button } from '../../common/Button/Button';
import { ConfirmModal } from '../../common/ConfirmModal/ConfirmModal';
import { EmptyState } from '../../common/EmptyState/EmptyState';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { useToastSafe } from '../../common/Toast/Toast';
import { WingmanWidgetAccess, WingmanWidgetApprovalNotice, useFailureToast } from './WingmanWidgetsSection';
import { WingmanWidgetPreview } from './WingmanWidgetPreview';
import { orderWidgets, widgetExchangeIds } from './widgetsWorkspace';
import historyStyles from './WingmanHistoryPanel.module.scss';
import styles from './WingmanWidgetsTab.module.scss';

// How long Add holds after a click, so a double click queues once but a request that never placed can be queued again.
const ADD_COOLDOWN_MS = 5000;

// A two-row dashboard tile at its natural size; a taller size shrinks to fit.
const PREVIEW_HEIGHT = 184;

/** Why widgets cannot be made now: Wingman is off or unavailable, or the selected provider cannot write them. */
export type WidgetsBlocked = 'off' | 'unavailable' | 'unsupported';

/**
 * The widgets Wingman made, newest first, and which one the pinned preview and the composer act on.
 * A widget created or changed during the session takes the selection; with none picked, the newest is selected.
 */
export function useWidgetsWorkspace(enabled: boolean, exchanges: readonly WingmanExchange[]) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [createNew, setCreateNew] = useState(false);
  const [revision, bumpRevision] = useReducer((n: number) => n + 1, 0);
  const api = useWingmanWidgets(enabled, (frame) => {
    if (frame.kind === 'created' || frame.kind === 'updated') {
      setSelectedId(frame.appId);
      setCreateNew(false);
    }
  });

  // Nothing else on this page watches the registry, so a created or changed widget would keep a stale or empty preview.
  useEffect(() => {
    if (enabled) void reloadMarketplaceApps().then(bumpRevision);
  }, [enabled]);
  useTopicCallback(APPS_CHANGED_TOPIC, enabled, () => { void reloadMarketplaceApps().then(bumpRevision); });

  const exchangeIds = useMemo(() => widgetExchangeIds(exchanges, api.widgets), [exchanges, api.widgets]);
  const widgets = useMemo(() => orderWidgets(api.widgets, exchanges, exchangeIds), [api.widgets, exchanges, exchangeIds]);
  const selected = widgets.find(w => w.id === selectedId) ?? widgets[0] ?? null;

  return {
    api,
    widgets,
    selected,
    /** The widget the composer asks changes to; null asks for a new one. */
    changing: createNew ? null : selected,
    revision,
    exchangeIdFor: (id: string) => exchangeIds.get(id) ?? null,
    select: (id: string) => { setSelectedId(id); setCreateNew(false); },
    startNew: () => setCreateNew(true),
  };
}

type Workspace = ReturnType<typeof useWidgetsWorkspace>;

/** The selected widget running live, pinned above the log, with its pending approval beside it. */
export function WingmanWidgetsPreviewPane({ workspace }: { workspace: Workspace }) {
  const { t } = useTranslation();
  const { selected, api, revision } = workspace;
  return (
    <div className={styles.previewPane}>
      {selected && <WingmanWidgetApprovalNotice widget={selected} api={api} />}
      <div
        className={styles.previewStage}
        style={{ height: PREVIEW_HEIGHT }}
        role="region"
        aria-label={selected ? t('wingman.widgets.preview.label', { name: selected.name }) : t('wingman.widgets.preview.empty')}
      >
        {selected ? (
          <WingmanWidgetPreview
            appId={selected.id}
            size={selected.defaultSize as PanelWidgetSize}
            label={selected.name}
            maxHeight={PREVIEW_HEIGHT}
            revision={revision}
          />
        ) : (
          <EmptyState title={t('wingman.widgets.preview.empty')} compact />
        )}
      </div>
    </div>
  );
}

interface WingmanWidgetsListProps {
  workspace: Workspace;
  onSelect: (id: string) => void;
}

/** Widgets Wingman made, newest first; the selected one shows its access and its Add and Delete. */
export function WingmanWidgetsList({ workspace, onSelect }: WingmanWidgetsListProps) {
  const { t } = useTranslation();
  const { push } = useToastSafe();
  const guard = useFailureToast();
  const { api, widgets, selected } = workspace;
  const [deleting, setDeleting] = useState<WingmanWidget | null>(null);
  const [queueRevision, refreshQueued] = useReducer((n: number) => n + 1, 0);
  useEffect(() => subscribePlacements(refreshQueued), []);
  useEffect(() => {
    const now = Date.now();
    const end = pendingPlacements().reduce((min, r) => (now - r.at < ADD_COOLDOWN_MS ? Math.min(min, r.at + ADD_COOLDOWN_MS) : min), Infinity);
    if (!Number.isFinite(end)) return;
    const timer = window.setTimeout(refreshQueued, Math.max(0, end - now));
    return () => window.clearTimeout(timer);
  }, [queueRevision]);
  const queuedRecently = (appId: string) => pendingPlacements().some(r => r.appId === appId && Date.now() - r.at < ADD_COOLDOWN_MS);

  const addToDashboard = (widget: WingmanWidget) => {
    enqueuePlacement({ requestId: createUuid(), appId: widget.id, size: widget.defaultSize });
    push({ title: t('wingman.widgets.addQueued', { name: widget.name }) });
  };

  return (
    <SettingsSection title={t('wingman.widgets.catalog.title')} description={t('wingman.widgets.description')} fill flush boxClassName={historyStyles.panelBox}>
      <ul className={historyStyles.list}>
        {widgets.length === 0 && <li className={historyStyles.empty}>{t('wingman.widgets.list.empty')}</li>}
        {widgets.map(widget => {
          const isSelected = selected?.id === widget.id;
          const waiting = widget.pending.hosts.length + widget.pending.actions.length > 0;
          return (
            <li key={widget.id} className={classNames(styles.item, isSelected && styles.itemSelected)} data-widget-id={widget.id}>
              <button type="button" className={historyStyles.entry} aria-pressed={isSelected} onClick={() => onSelect(widget.id)}>
                <span className={historyStyles.what}>{widget.name}</span>
                {waiting && <span className={styles.waiting}>{t('wingman.widgets.waiting')}</span>}
              </button>
              {isSelected && (
                <div className={styles.detail}>
                  {widget.description && <p className={styles.description}>{widget.description}</p>}
                  <WingmanWidgetAccess widget={widget} api={api} />
                  <div className={styles.actions}>
                    <Button size="sm" tone="accent" icon={<Plus size={14} aria-hidden />} disabled={queuedRecently(widget.id)} onClick={() => addToDashboard(widget)}>{t('wingman.widgets.add')}</Button>
                    <Button size="sm" tone="danger" icon={<Trash2 size={14} aria-hidden />} onClick={() => setDeleting(widget)}>{t('wingman.widgets.delete')}</Button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <ConfirmModal
        open={deleting !== null}
        title={t('wingman.widgets.deleteTitle', { name: deleting?.name ?? '' })}
        message={t('wingman.widgets.deleteMessage')}
        confirmLabel={t('wingman.widgets.delete')}
        onConfirm={() => {
          const target = deleting;
          setDeleting(null);
          if (target) void guard(() => api.remove(target.id));
        }}
        onCancel={() => setDeleting(null)}
      />
    </SettingsSection>
  );
}
