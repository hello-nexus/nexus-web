import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Undo2 } from 'lucide-react';
import { useTranslation } from '../../../lib/i18n';
import { useWingmanWidgets } from '../../../hooks/useWingmanWidgets';
import { useTopicCallback } from '../../../hooks/useMultiplexSocket';
import { APPS_CHANGED_TOPIC } from '../../../api/store';
import { reloadMarketplaceApps, typeForMarketplace } from '../../../widgets/marketplaceRegistry';
import { fetchWingmanWidgetUsage, hasPendingAccess, type WingmanWidget, type WingmanWidgetUse } from '../../../api/wingmanWidgets';
import type { PanelWidgetSize } from '../../../panel/types';
import { Button } from '../../common/Button/Button';
import { ChipGroup } from '../../common/ChipGroup/ChipGroup';
import { ConfirmModal } from '../../common/ConfirmModal/ConfirmModal';
import { PromptModal } from '../../common/PromptModal/PromptModal';
import { isNameTaken } from '../../../lib/nameCollision';
import builtinWidgetNames from '../../../lib/builtinWidgetNames.json';
import { EmptyState } from '../../common/EmptyState/EmptyState';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { WingmanWidgetAccess, WingmanWidgetApprovalNotice, useFailureToast } from './WingmanWidgetsSection';
import { WingmanWidgetPreview } from './WingmanWidgetPreview';
import { DEFAULT_PREVIEW_CHROME, orderWidgets, placedSizeOf, previewSize, previewStageHeight, previewSizes } from './widgetsWorkspace';
import { useDashboardLayoutRead } from './useDashboardLayoutRead';
import { PanelWidgetCatalog } from '../../../panel/editor/PanelWidgetCatalog';
import { useUiSettings } from '../../../hooks/useUiSettings';
import { DEFAULT_ACCENT } from '../../../lib/settings';
import { buildEmbeddedPanelThemeVars, useDocumentResolvedThemeMode } from '../../../panel/theme/panelTheme';
import historyStyles from './WingmanHistoryPanel.module.scss';
import styles from './WingmanWidgetsTab.module.scss';

// The catalog draws as the desktop app's Add a widget does.
const CATALOG_SURFACE = 'desktop';
const CATALOG_VARIANT = 'desktop-modal';

const IN_USE_TONE = 'warning';

// The service's name limit.
const WIDGET_NAME_MAX = 40;

// Built-in widget names per locale, generated with the copy the service embeds. English and the current UI language are reserved.
const BUILTIN_NAMES = builtinWidgetNames.locales as Record<string, string[]>;
const builtinNameItems = (language: string) =>
  [...new Set([...(BUILTIN_NAMES.en ?? []), ...(BUILTIN_NAMES[language] ?? [])])].map(name => ({ id: name, name }));

/** Why widgets cannot be made now: Wingman is off or unavailable, or the selected provider cannot write them. */
export type WidgetsBlocked = 'off' | 'unavailable' | 'unsupported';

/**
 * The widgets Wingman made, newest first, and which one the pinned preview and the composer act on.
 * A widget created or changed during the session takes the selection; with none picked, the newest is selected.
 */
export function useWidgetsWorkspace(enabled: boolean) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [createNew, setCreateNew] = useState(false);
  // Widgets made or changed during this visit, newest first: the list shows them above the rest.
  const [touched, setTouched] = useState<string[]>([]);
  const api = useWingmanWidgets(enabled, (frame) => {
    if (frame.kind === 'created' || frame.kind === 'updated') {
      setSelectedId(frame.appId);
      setCreateNew(false);
      setTouched(cur => [frame.appId, ...cur.filter(id => id !== frame.appId)]);
    }
    // An approval changes what the listing grants the running widget; the preview restarts once the listing says so.
    if (frame.kind === 'approval') void reloadMarketplaceApps();
  });

  // Nothing else on this page watches the registry, so a created or changed widget would keep a stale or empty preview.
  useEffect(() => {
    if (enabled) void reloadMarketplaceApps();
  }, [enabled]);
  useTopicCallback(APPS_CHANGED_TOPIC, enabled, () => { void reloadMarketplaceApps(); });

  const widgets = useMemo(() => orderWidgets(api.widgets, touched), [api.widgets, touched]);
  // Pressing + leaves no widget selected, so the preview shows its empty state and the composer asks for a new one.
  const selected = createNew ? null : widgets.find(w => w.id === selectedId) ?? widgets[0] ?? null;
  const dashboardLayout = useDashboardLayoutRead(enabled);
  // A pick belongs to the widget it was made on, so selecting another widget starts from its own default.
  const [picked, setPicked] = useState<{ id: string; size: string } | null>(null);
  const sizes = selected ? previewSizes(selected) : [];
  const size = selected ? previewSize(selected, placedSizeOf(dashboardLayout, selected.id), picked?.id === selected.id ? picked.size : null) : null;
  // The column the preview and the chat share: its own height, not the window's, decides how tall the preview may be.
  const [columnHeight, setColumnHeight] = useState(0);
  const columnRef = useObservedRef(useCallback((el: HTMLElement) => setColumnHeight(el.clientHeight), []));
  // What the preview section takes besides the stage (title row, padding, an approval notice), measured so a taller header counts.
  const [chrome, setChrome] = useState(DEFAULT_PREVIEW_CHROME);
  const previewBlockRef = useObservedRef(useCallback((el: HTMLElement) => {
    const stage = el.querySelector<HTMLElement>('[data-preview-stage]');
    if (stage) setChrome(el.offsetHeight - stage.offsetHeight);
  }, []));
  const stageHeight = previewStageHeight(size ?? '2x2', columnHeight, chrome);
  const select = useCallback((id: string) => { setSelectedId(id); setCreateNew(false); }, []);

  return {
    api,
    widgets,
    /** The widget list has been read from the service: an empty `widgets` before that is not "no widgets". */
    widgetsLoaded: api.loaded,
    selected,
    /** The widget the composer asks changes to; null asks for a new one. */
    changing: selected,
    /** The size the widget is placed at on the dashboard, or null. */
    placedSizeFor: (id: string) => placedSizeOf(dashboardLayout, id),
    /** The sizes the preview switches between, the one it shows, and the stage height that size takes. */
    sizes,
    size,
    stageHeight,
    columnRef,
    previewBlockRef,
    chooseSize: (next: string) => { if (selected) setPicked({ id: selected.id, size: next }); },
    select,
    startNew: () => setCreateNew(true),
  };
}

type Workspace = ReturnType<typeof useWidgetsWorkspace>;

/** A callback ref that runs `measure` on the element now and whenever it resizes, and stops when it detaches. */
export function useObservedRef(measure: (el: HTMLElement) => void) {
  const observer = useRef<ResizeObserver | null>(null);
  return useCallback((el: HTMLElement | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!el) return;
    const update = () => measure(el);
    update();
    if (typeof ResizeObserver === 'undefined') return;
    observer.current = new ResizeObserver(update);
    observer.current.observe(el);
  }, [measure]);
}

/** The "+ Add" control right after the "Preview" label, on the same row and height as the size chips. */
export function WingmanPreviewAddButton({ workspace, onAdd }: { workspace: Workspace; onAdd: (widget: WingmanWidget) => void }) {
  const { t } = useTranslation();
  const guard = useFailureToast();
  const target = workspace.selected;
  if (!target) return null;
  return (
    <>
      <Button size="sm" tone="accent" icon={<Plus size={14} aria-hidden />} onClick={() => onAdd(target)}>
        {t('store.place.add')}
      </Button>
      {target.canUndo && target.revision && (
        <Button size="sm" icon={<Undo2 size={14} aria-hidden />} onClick={() => { void guard(() => workspace.api.undo(target)); }}>
          {t('wingman.widgets.undo')}
        </Button>
      )}
    </>
  );
}

/** The preview's size chips, for the "Preview" section header's right-hand slot. Nothing for a widget with one size. */
export function WingmanPreviewSizeChips({ workspace }: { workspace: Workspace }) {
  const { t } = useTranslation();
  const { sizes, size, chooseSize } = workspace;
  if (!size || sizes.length <= 1) return null;
  return (
    <ChipGroup
      ariaLabel={t('wingman.widgets.preview.size')}
      options={sizes.map(s => ({ key: s, label: s }))}
      activeKey={size}
      onChange={chooseSize}
    />
  );
}

/** The selected widget running live, pinned above the log, with its pending approval beside it. */
export function WingmanWidgetsPreviewPane({ workspace }: { workspace: Workspace }) {
  const { t } = useTranslation();
  const { selected, api, size, stageHeight } = workspace;
  return (
    <div className={styles.previewPane}>
      {selected && <WingmanWidgetApprovalNotice widget={selected} api={api} />}
      <div
        className={styles.previewStage}
        style={{ height: stageHeight }}
        data-preview-stage
        role="region"
        aria-label={selected ? t('wingman.widgets.preview.label', { name: selected.name }) : t('wingman.widgets.preview.empty')}
      >
        {selected && size ? (
          <WingmanWidgetPreview
            appId={selected.id}
            size={size as PanelWidgetSize}
            label={selected.name}
            maxHeight={stageHeight}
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
  /** Starts a new widget: nothing selected, the composer asks for a fresh one. */
  onNew: () => void;
}

/** Widgets Wingman made, last modified first, in the Add a widget catalog, with hover rename and delete on each tile. */
export function WingmanWidgetsList({ workspace, onSelect, onNew }: WingmanWidgetsListProps) {
  const { t, language } = useTranslation();
  const guard = useFailureToast();
  const mode = useDocumentResolvedThemeMode(true);
  const { settings } = useUiSettings();
  const builtinItems = useMemo(() => builtinNameItems(language), [language]);
  const { api, widgets, selected } = workspace;
  const deleted = api.lastDeleted;
  const [deleting, setDeleting] = useState<{ widget: WingmanWidget; uses: WingmanWidgetUse[] | null } | null>(null);
  const [renaming, setRenaming] = useState<WingmanWidget | null>(null);
  const taken = (widget: WingmanWidget, name: string) =>
    isNameTaken(widgets.map(w => ({ id: w.id, name: w.name })), name, widget.id)
    || isNameTaken(builtinItems, name);
  // Looked up before the dialog opens, so it never appears without the screens it has to name. Only the last ask opens one.
  const deleteAsk = useRef(0);
  const askDelete = async (widget: WingmanWidget) => {
    const mine = ++deleteAsk.current;
    const uses = await fetchWingmanWidgetUsage(widget.id);
    if (mine === deleteAsk.current) setDeleting({ widget, uses });
  };
  const useLabel = (use: WingmanWidgetUse) => {
    const where = use.surface === 'dashboard' ? t('gallery.page.usage.dashboard') : use.name || t('gallery.page.usage.panel');
    return use.presetOnly ? t('wingman.widgets.deletePreset', { name: where }) : where;
  };
  const inUse = (deleting?.uses?.length ?? 0) > 0;
  const waiting = t('wingman.widgets.waiting');
  const items = useMemo(
    () => widgets.map(w => ({ type: typeForMarketplace(w.id), name: w.name, badge: hasPendingAccess(w) ? waiting : undefined })),
    [widgets, waiting],
  );
  const themeStyle = useMemo(() => buildEmbeddedPanelThemeVars(settings.accentColor || DEFAULT_ACCENT, mode), [settings.accentColor, mode]);

  return (
    <SettingsSection
      title={t('wingman.widgets.catalog.title')}
      action={deleted && (
        <Button size="sm" icon={<Undo2 size={14} aria-hidden />} onClick={() => { void guard(() => api.undo(deleted)); }}>
          {t('wingman.widgets.undoDelete', { name: deleted.name })}
        </Button>
      )}
      fill
      flush
      boxClassName={historyStyles.panelBox}
    >
      <PanelWidgetCatalog
        surface={CATALOG_SURFACE}
        variant={CATALOG_VARIANT}
        searchable={widgets.length > 0}
        themeMode={mode}
        themeStyle={themeStyle}
        selectedWidgetType={selected ? typeForMarketplace(selected.id) : undefined}
        onAdd={(type) => {
          const picked = widgets.find(w => typeForMarketplace(w.id) === type);
          if (picked) onSelect(picked.id);
        }}
        collection={{
          items,
          emptyLabel: t('wingman.widgets.list.empty'),
          onCreate: onNew,
          createLabel: t('wingman.widgets.createNew'),
          onRename: (type) => {
            const picked = widgets.find(w => typeForMarketplace(w.id) === type);
            if (picked) setRenaming(picked);
          },
          renameAriaLabel: t('wingman.widgets.rename'),
          onDelete: (type) => {
            const picked = widgets.find(w => typeForMarketplace(w.id) === type);
            if (picked) void askDelete(picked);
          },
          deleteAriaLabel: t('wingman.widgets.delete'),
          selection: selected && hasPendingAccess(selected) ? (
            <div className={styles.detail} data-widget-id={selected.id}>
              <WingmanWidgetAccess widget={selected} api={api} />
            </div>
          ) : undefined,
        }}
      />
      <PromptModal
        open={renaming !== null}
        title={t('wingman.widgets.rename.title')}
        message={t('wingman.widgets.rename.label')}
        initialValue={renaming?.name ?? ''}
        maxLength={WIDGET_NAME_MAX}
        confirmLabel={t('wingman.widgets.rename')}
        validate={(value) => {
          if (!renaming) return null;
          if (!value.trim()) return t('wingman.widgets.rename.empty');
          return taken(renaming, value) ? t('wingman.widgets.rename.taken') : null;
        }}
        onConfirm={async (value) => {
          const target = renaming;
          if (!target) return null;
          const result = await api.rename(target.id, value.trim());
          if (result.kind === 'taken') return t('wingman.widgets.rename.taken');
          if (result.kind === 'failed') return t('wingman.widgets.rename.failed');
          setRenaming(null);
          return null;
        }}
        onCancel={() => setRenaming(null)}
      />
      <ConfirmModal
        open={deleting !== null}
        title={t('wingman.widgets.deleteTitle', { name: deleting?.widget.name ?? '' })}
        message={t(inUse ? 'wingman.widgets.deleteInUse' : deleting?.uses ? 'wingman.widgets.deleteUnused' : 'wingman.widgets.deleteMessage')}
        bullets={inUse ? deleting!.uses!.map(useLabel) : undefined}
        bulletTone={IN_USE_TONE}
        confirmLabel={t('wingman.widgets.delete')}
        onConfirm={() => {
          const target = deleting?.widget;
          setDeleting(null);
          if (target) void guard(() => api.remove(target));
        }}
        onCancel={() => setDeleting(null)}
      />
    </SettingsSection>
  );
}
