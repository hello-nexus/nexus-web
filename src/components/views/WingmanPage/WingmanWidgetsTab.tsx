import { useCallback, useEffect, useMemo, useState } from 'react';
import classNames from 'classnames';
import { Plus, Trash2 } from 'lucide-react';
import { useTranslation } from '../../../lib/i18n';
import { useWingmanWidgets } from '../../../hooks/useWingmanWidgets';
import { useTopicCallback } from '../../../hooks/useMultiplexSocket';
import { APPS_CHANGED_TOPIC } from '../../../api/store';
import { reloadMarketplaceApps } from '../../../widgets/marketplaceRegistry';
import { hasPendingAccess, type WingmanWidget } from '../../../api/wingmanWidgets';
import type { WingmanExchange } from '../../../api/wingman';
import type { PanelWidgetSize } from '../../../panel/types';
import { Button } from '../../common/Button/Button';
import { ChipGroup } from '../../common/ChipGroup/ChipGroup';
import { HoverTooltip } from '../../common/HoverTooltip/HoverTooltip';
import { ConfirmModal } from '../../common/ConfirmModal/ConfirmModal';
import { EmptyState } from '../../common/EmptyState/EmptyState';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { WingmanWidgetAccess, WingmanWidgetApprovalNotice, useFailureToast } from './WingmanWidgetsSection';
import { WingmanWidgetPreview } from './WingmanWidgetPreview';
import { orderWidgets, placedSizeOf, previewSize, previewSizes, widgetExchangeIds } from './widgetsWorkspace';
import { useDashboardLayoutRead } from './useDashboardLayoutRead';
import historyStyles from './WingmanHistoryPanel.module.scss';
import styles from './WingmanWidgetsTab.module.scss';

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
  const api = useWingmanWidgets(enabled, (frame) => {
    if (frame.kind === 'created' || frame.kind === 'updated') {
      setSelectedId(frame.appId);
      setCreateNew(false);
    }
    // An approval changes what the listing grants the running widget; the preview restarts once the listing says so.
    if (frame.kind === 'approval') void reloadMarketplaceApps();
  });

  // Nothing else on this page watches the registry, so a created or changed widget would keep a stale or empty preview.
  useEffect(() => {
    if (enabled) void reloadMarketplaceApps();
  }, [enabled]);
  useTopicCallback(APPS_CHANGED_TOPIC, enabled, () => { void reloadMarketplaceApps(); });

  const exchangeIds = useMemo(() => widgetExchangeIds(exchanges, api.widgets), [exchanges, api.widgets]);
  const widgets = useMemo(() => orderWidgets(api.widgets, exchanges, exchangeIds), [api.widgets, exchanges, exchangeIds]);
  // Pressing + leaves no widget selected, so the preview shows its empty state and the composer asks for a new one.
  const selected = createNew ? null : widgets.find(w => w.id === selectedId) ?? widgets[0] ?? null;
  const dashboardLayout = useDashboardLayoutRead(enabled);
  const select = useCallback((id: string) => { setSelectedId(id); setCreateNew(false); }, []);

  return {
    api,
    widgets,
    selected,
    /** The widget the composer asks changes to; null asks for a new one. */
    changing: selected,
    /** The size the widget is placed at on the dashboard, or null. */
    placedSizeFor: (id: string) => placedSizeOf(dashboardLayout, id),
    exchangeIdFor: (id: string) => exchangeIds.get(id) ?? null,
    select,
    startNew: () => setCreateNew(true),
  };
}

type Workspace = ReturnType<typeof useWidgetsWorkspace>;

/** The selected widget running live, pinned above the log, with its pending approval beside it. */
export function WingmanWidgetsPreviewPane({ workspace }: { workspace: Workspace }) {
  const { t } = useTranslation();
  const { selected, api } = workspace;
  // A pick belongs to the widget it was made on, so selecting another widget starts from its own default.
  const [picked, setPicked] = useState<{ id: string; size: string } | null>(null);
  const sizes = selected ? previewSizes(selected) : [];
  const size = selected ? previewSize(selected, workspace.placedSizeFor(selected.id), picked?.id === selected.id ? picked.size : null) : null;
  return (
    <div className={styles.previewPane}>
      {selected && <WingmanWidgetApprovalNotice widget={selected} api={api} />}
      {selected && size && sizes.length > 1 && (
        <ChipGroup
          className={styles.sizePicker}
          ariaLabel={t('wingman.widgets.preview.size')}
          options={sizes.map(s => ({ key: s, label: s }))}
          activeKey={size}
          onChange={(next) => setPicked({ id: selected.id, size: next })}
        />
      )}
      <div
        className={styles.previewStage}
        style={{ height: PREVIEW_HEIGHT }}
        role="region"
        aria-label={selected ? t('wingman.widgets.preview.label', { name: selected.name }) : t('wingman.widgets.preview.empty')}
      >
        {selected && size ? (
          <WingmanWidgetPreview
            appId={selected.id}
            size={size as PanelWidgetSize}
            label={selected.name}
            maxHeight={PREVIEW_HEIGHT}
            grantsKey={selected.approved.hosts.join(',')}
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
  /** Opens the screen picker for a widget. */
  onAdd: (widget: WingmanWidget) => void;
  /** Starts a new widget: nothing selected, the composer asks for a fresh one. */
  onNew: () => void;
}

/** Widgets Wingman made, newest first; the selected one shows its access and its Add and Delete. */
export function WingmanWidgetsList({ workspace, onSelect, onAdd, onNew }: WingmanWidgetsListProps) {
  const { t } = useTranslation();
  const guard = useFailureToast();
  const { api, widgets, selected } = workspace;
  const [deleting, setDeleting] = useState<WingmanWidget | null>(null);

  return (
    <SettingsSection
      title={t('wingman.widgets.catalog.title')}
      action={(
        <HoverTooltip body={t('wingman.widgets.createNew')}>
          <Button size="sm" icon={<Plus size={14} aria-hidden />} aria-label={t('wingman.widgets.createNew')} onClick={onNew} />
        </HoverTooltip>
      )}
      fill
      flush
      boxClassName={historyStyles.panelBox}
    >
      <ul className={historyStyles.list}>
        {widgets.length === 0 && <li className={historyStyles.empty}>{t('wingman.widgets.list.empty')}</li>}
        {widgets.map(widget => {
          const isSelected = selected?.id === widget.id;
          const waiting = hasPendingAccess(widget);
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
                    <Button size="sm" tone="accent" icon={<Plus size={14} aria-hidden />} onClick={() => onAdd(widget)}>{t('store.place.add')}</Button>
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
