import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  Eye, EyeOff, GripVertical, ListChecks, Monitor, MoveHorizontal, MoveVertical, Palette, Plus, Rows3,
  RotateCcw, Scaling, Type, Move, Sparkles, Square, Layers, AlertTriangle, Activity,
} from 'lucide-react';
import { DeviceModal } from '../../common/DeviceModal/DeviceModal';
import { Button } from '../../common/Button/Button';
import { ChipGroup } from '../../common/ChipGroup/ChipGroup';
import { ConfirmModal } from '../../common/ConfirmModal/ConfirmModal';
import { PromptModal } from '../../common/PromptModal/PromptModal';
import { SettingRow, SettingSelect, SettingToggle } from '../../common/SettingRow/SettingRow';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { SortableList } from '../../common/SortableList/SortableList';
import { Tabs } from '../../common/Tabs/Tabs';
import { Toggle } from '../../common/Toggle/Toggle';
import { MonitorActivity } from '../../icons/monitorActivityIcon';
import {
  PERF_OVERLAY_PRESET_CAP, PERF_OVERLAY_PRESET_NAME_MAX,
  type PerfOverlayGraphSize, type PerfOverlayLayout,
  type PerfOverlayPatch, type PerfOverlayPreset, type PerfOverlayShow,
} from '../../../api/perfOverlay';
import { fetchDisplayTopology, type TopologyDisplay } from '../../../api/displays';
import { useTranslation } from '../../../lib/i18n';
import {
  builtInFirst, groupCatalog, groupLabelKey, itemLabelKey, modeLabelKey, modesFor,
  PERF_OVERLAY_OFFSET, PERF_OVERLAY_OPACITY, PERF_OVERLAY_SCALE, presetFieldsOf, presetNameKey, presetNameTaken,
  reorderItems, setItemColor, setItemMode, toggleItem, usesHorizontalOffset,
} from './perfOverlayMetrics';
import type { PerfOverlayApi, PresetOutcome } from './usePerfOverlay';
import { PerfOverlayColorButton } from './PerfOverlayColorButton';
import { itemColorDraftKey, PerfOverlayDrafts, type NumberDraftKey } from './perfOverlayDrafts';
import { PerfOverlayAnchorPicker } from './PerfOverlayAnchorPicker';
import { PerfOverlayDraftSlider } from './PerfOverlayDraftSlider';
import { PerfOverlayLivePreview } from './PerfOverlayLivePreview';
import { PerfOverlayPresetCard } from './PerfOverlayPresetCard';
import styles from './PerfOverlayModal.module.scss';

const DRAFT_VALUE_COLOR = 'valueColor';
const DRAFT_LABEL_COLOR = 'labelColor';
const DRAFT_PLATE_COLOR = 'plateColor';
const MENU_ALIGN_END = 'end' as const;
const CUSTOM_PRESET_ID = 'custom';
const TAB_DATA = 'data';
const TAB_LOOK = 'look';
const TAB_POSITION = 'position';
type TabKey = typeof TAB_DATA | typeof TAB_LOOK | typeof TAB_POSITION;

const GRAPH_SIZES: readonly PerfOverlayGraphSize[] = ['small', 'medium', 'large'];
const GRAPH_SIZE_KEYS: Record<PerfOverlayGraphSize, string> = {
  small: 'settings.perfOverlay.graphSize.small',
  medium: 'settings.perfOverlay.graphSize.medium',
  large: 'settings.perfOverlay.graphSize.large',
};
const LAYOUT_KEYS: Record<PerfOverlayLayout, string> = {
  stacked: 'settings.perfOverlay.layout.stacked',
  strip: 'settings.perfOverlay.layout.strip',
};

interface ModalProps {
  open: boolean;
  onClose: () => void;
  api: PerfOverlayApi;
  serviceOnline: boolean;
}

/**
 * The overlay's personalization modal: a live preview, preset cards, then Data, Look and Position tabs.
 * Every control sends its change at once; sliders send on release, so the service sees one write per gesture.
 */
export function PerfOverlayModal({ open, onClose, api, serviceOnline }: ModalProps) {
  const { t } = useTranslation();
  const { state, apply } = api;
  const [tab, setTab] = useState<TabKey>(TAB_DATA);
  const [displays, setDisplays] = useState<TopologyDisplay[]>([]);
  // Slider values mid-gesture; the preview follows them, the service hears only the release.
  const [drafts] = useState(() => new PerfOverlayDrafts());
  const [saveOpen, setSaveOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<PerfOverlayPreset | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PerfOverlayPreset | null>(null);
  const [deleteFailed, setDeleteFailed] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const onSelectPreset = useCallback((id: string) => { void apply({ preset: id }); }, [apply]);

  // A draft lives exactly as long as its gesture: its own release clears it, and each control clears it on unmount.
  // An answer from the service must not, or a drag in progress would snap back. Closing drops whatever is left.
  useEffect(() => () => drafts.clearAll(), [drafts]);

  useEffect(() => {
    if (!open || !serviceOnline) return;
    let cancelled = false;
    void fetchDisplayTopology()
      .then(topo => { if (!cancelled && topo) setDisplays(topo.displays); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [open, serviceOnline]);

  if (!state) return null;

  const disabled = !serviceOnline;
  const send = (patch: PerfOverlayPatch) => { void apply(patch); };

  const nameOf = (id: string) => {
    const key = itemLabelKey(id);
    return key ? t(key) : id;
  };
  const presetName = (p: PerfOverlayPreset) => {
    if (p.name) return p.name;
    const key = presetNameKey(p.id);
    return key ? t(key) : p.id;
  };
  const builtInNames = state.presets.filter(p => p.builtIn).map(presetName);
  const userCount = state.presets.filter(p => !p.builtIn).length;
  const atCap = userCount >= PERF_OVERLAY_PRESET_CAP;

  const slider = (
    key: NumberDraftKey, label: string, range: { min: number; max: number; step: number },
    format: (v: number) => string, icon: ReactNode, opts: { nested?: boolean; disabled?: boolean } = {},
  ) => (
    <PerfOverlayDraftSlider
      store={drafts}
      draftKey={key}
      label={label}
      range={range}
      value={state[key]}
      format={format}
      icon={icon}
      disabled={disabled || opts.disabled === true}
      {...(opts.nested ? { nested: true } : {})}
      onCommit={v => send({ [key]: v })}
    />
  );

  const enabledIds = state.items.map(i => i.id);
  const catalogById = new Map(state.catalog.map(e => [e.id, e]));

  const outcomeMessage = (outcome: PresetOutcome): string => {
    switch (outcome) {
      case 'cap': return t('settings.perfOverlay.presets.capReached', { max: PERF_OVERLAY_PRESET_CAP });
      case 'badName': return t('settings.perfOverlay.presets.badName', { max: PERF_OVERLAY_PRESET_NAME_MAX });
      case 'gone': return t('settings.perfOverlay.presets.gone');
      default: return t('settings.perfOverlay.presets.saveFailed');
    }
  };
  const openDelete = (p: PerfOverlayPreset) => { setDeleteFailed(false); setDeleteTarget(p); };

  const customPreset: PerfOverlayPreset = { id: CUSTOM_PRESET_ID, builtIn: true, name: null, config: presetFieldsOf(state) };

  const presetsSection = (
    <section className={styles.block} aria-label={t('settings.perfOverlay.presets.label')}>
      <div className={styles.blockHead}>
        <h4 className={styles.blockTitle}>{t('settings.perfOverlay.presets.label')}</h4>
        <div className={styles.blockActions}>
          {state.presetModified && (
            <Button
              type="button" tone="ghost" size="sm" icon={<RotateCcw size={14} />} disabled={disabled}
              onClick={() => send({ resetPreset: true })}
            >
              {t('settings.perfOverlay.presets.reset')}
            </Button>
          )}
          <Button
            type="button" tone="neutral" size="sm" icon={<Plus size={14} />}
            disabled={disabled || atCap} onClick={() => setSaveOpen(true)}
          >
            {t('settings.perfOverlay.presets.save')}
          </Button>
        </div>
      </div>
      <div className={styles.cards}>
        {builtInFirst(state.presets).map(p => (
          <PerfOverlayPresetCard
            key={p.id}
            preset={p}
            name={presetName(p)}
            selected={state.preset === p.id}
            modified={state.presetModified}
            disabled={disabled}
            catalog={state.catalog}
            onSelect={onSelectPreset}
            onRename={setRenameTarget}
            onDelete={openDelete}
          />
        ))}
        {state.preset === CUSTOM_PRESET_ID && (
          <PerfOverlayPresetCard
            preset={customPreset}
            name={presetName(customPreset)}
            selected
            modified={false}
            disabled={disabled}
            catalog={state.catalog}
            onSelect={onSelectPreset}
            onRename={setRenameTarget}
            onDelete={openDelete}
          />
        )}
      </div>
      {atCap && <p className={styles.hint}>{t('settings.perfOverlay.presets.capReached', { max: PERF_OVERLAY_PRESET_CAP })}</p>}
    </section>
  );

  const renderEnabledRow = (id: string, args: Parameters<Parameters<typeof SortableList>[0]['renderRow']>[1]) => {
    const item = state.items.find(i => i.id === id);
    if (!item) return null;
    const entry = catalogById.get(id);
    const name = nameOf(id);
    const modes = modesFor(entry, item.show);
    const unavailable = entry ? !entry.available : false;
    return (
      <div
        ref={args.ref}
        style={args.style}
        className={`${styles.itemRow} ${args.isDragging ? args.placeholderClassName : ''}`}
        data-unavailable={unavailable ? 'true' : undefined}
        role="listitem"
      >
        <button
          type="button"
          className={styles.handle}
          aria-label={t('settings.perfOverlay.item.reorder', { name })}
          disabled={disabled}
          {...(args.attributes as Record<string, unknown>)}
          {...(args.listeners ?? {})}
        >
          <GripVertical size={16} aria-hidden />
        </button>
        <span className={styles.itemName}>
          <span className={styles.itemNameText}>{name}</span>
          {unavailable && <span className={styles.reason}>{t('settings.perfOverlay.item.unavailable')}</span>}
        </span>
        <span className={styles.modeCol}>
          {modes.length > 1 && (
          <ChipGroup
            className={styles.modeChips}
            ariaLabel={t('settings.perfOverlay.mode.label', { name })}
            options={modes.map(m => ({ key: m, label: t(modeLabelKey(m)), disabled }))}
            activeKey={item.show}
            onChange={key => send({ items: setItemMode(state.items, id, key as PerfOverlayShow) })}
          />
          )}
        </span>
        <PerfOverlayColorButton
          store={drafts}
          draftKey={itemColorDraftKey(id)}
          value={item.color ?? state.valueColor}
          ariaLabel={t('settings.perfOverlay.item.colorFor', { name })}
          onCommit={hex => send({ items: setItemColor(state.items, id, hex) })}
          onReset={item.color ? () => send({ items: setItemColor(state.items, id, null) }) : undefined}
          disabled={disabled}
        />
        <Toggle
          size="sm"
          checked
          ariaLabel={t('settings.perfOverlay.item.toggle', { name })}
          onChange={() => send({ items: toggleItem(state.items, state.catalog, id, false) })}
          disabled={disabled}
        />
      </div>
    );
  };

  const dataTab = (
    <div className={styles.tabBody}>
      <SettingsSection title={t('settings.perfOverlay.data.shown')}>
        {enabledIds.length === 0 ? (
          <p className={styles.empty}>{t('settings.perfOverlay.data.empty')}</p>
        ) : (
          <SortableList
            ids={enabledIds}
            ariaLabel={t('settings.perfOverlay.data.shown')}
            onReorder={order => send({ items: reorderItems(state.items, order) })}
            renderRow={renderEnabledRow}
            opaqueOverlay
          />
        )}
      </SettingsSection>
      {groupCatalog(state.catalog).map(g => {
        const rest = g.entries.filter(e => !enabledIds.includes(e.id));
        if (rest.length === 0) return null;
        const key = groupLabelKey(g.group);
        return (
          <SettingsSection key={g.group} title={key ? t(key) : g.group}>
            {rest.map(e => {
              const name = nameOf(e.id);
              return (
                <div key={e.id} className={styles.addRow} data-unavailable={e.available ? undefined : 'true'}>
                  <span className={styles.itemName}>
                    <span className={styles.itemNameText}>{name}</span>
                    {!e.available && <span className={styles.reason}>{t('settings.perfOverlay.item.unavailable')}</span>}
                  </span>
                  <Toggle
                    size="sm"
                    checked={false}
                    ariaLabel={t('settings.perfOverlay.item.toggle', { name })}
                    onChange={() => send({ items: toggleItem(state.items, state.catalog, e.id, true) })}
                    disabled={disabled || !e.available}
                  />
                </div>
              );
            })}
          </SettingsSection>
        );
      })}
    </div>
  );

  const hasGraph = state.items.some(i => i.show === 'graph');
  const lookTab = (
    <div className={styles.tabBody}>
      <SettingsSection>
        <SettingRow label={t('settings.perfOverlay.look.layout')} icon={<Rows3 />} iconLeading="subtle" disabled={disabled}>
          <ChipGroup
            ariaLabel={t('settings.perfOverlay.look.layout')}
            options={(['stacked', 'strip'] as const).map(l => ({
              key: l, label: t(LAYOUT_KEYS[l]), disabled,
            }))}
            activeKey={state.layout}
            onChange={key => send({ layout: key as PerfOverlayLayout })}
          />
        </SettingRow>
        {slider('scalePercent', t('settings.perfOverlay.size.label'), PERF_OVERLAY_SCALE, v => `${v}%`, <Scaling />)}
        <SettingRow label={t('settings.perfOverlay.look.valueColor')} icon={<Palette />} iconLeading="subtle" disabled={disabled}>
          <PerfOverlayColorButton
            store={drafts}
            draftKey={DRAFT_VALUE_COLOR}
            value={state.valueColor}
            ariaLabel={t('settings.perfOverlay.look.valueColor')}
            onCommit={hex => send({ valueColor: hex })}
            disabled={disabled}
          />
        </SettingRow>
        <SettingRow label={t('settings.perfOverlay.look.labelColor')} icon={<Type />} iconLeading="subtle" disabled={disabled}>
          <PerfOverlayColorButton
            store={drafts}
            draftKey={DRAFT_LABEL_COLOR}
            value={state.labelColor}
            ariaLabel={t('settings.perfOverlay.look.labelColor')}
            onCommit={hex => send({ labelColor: hex })}
            disabled={disabled}
          />
        </SettingRow>
        <SettingToggle
          label={t('settings.perfOverlay.look.outline')}
          icon={<Square />}
          iconLeading="subtle"
          checked={state.outline}
          onChange={v => send({ outline: v })}
          disabled={disabled}
        />
        <SettingToggle
          label={t('settings.perfOverlay.plate.label')}
          description={t('settings.perfOverlay.plate.description')}
          icon={<Layers />}
          iconLeading="subtle"
          checked={state.plate}
          onChange={v => send({ plate: v })}
          disabled={disabled}
        />
        {state.plate && (
          <>
            {slider('plateOpacity', t('settings.perfOverlay.look.plateOpacity'), PERF_OVERLAY_OPACITY, v => `${v}%`, <Eye />, { nested: true })}
            <SettingRow label={t('settings.perfOverlay.look.plateColor')} icon={<Palette />} iconLeading="subtle" disabled={disabled} nested>
              <PerfOverlayColorButton
                store={drafts}
                draftKey={DRAFT_PLATE_COLOR}
                value={state.plateColor}
                ariaLabel={t('settings.perfOverlay.look.plateColor')}
                onCommit={hex => send({ plateColor: hex })}
                disabled={disabled}
              />
            </SettingRow>
          </>
        )}
        <SettingToggle
          label={t('settings.perfOverlay.look.warning')}
          description={t('settings.perfOverlay.look.warningDescription')}
          icon={<AlertTriangle />}
          iconLeading="subtle"
          checked={state.thresholdColors}
          onChange={v => send({ thresholdColors: v })}
          disabled={disabled}
        />
        {hasGraph && (
          <SettingRow label={t('settings.perfOverlay.look.graphSize')} icon={<Activity />} iconLeading="subtle" disabled={disabled}>
            <ChipGroup
              ariaLabel={t('settings.perfOverlay.look.graphSize')}
              options={GRAPH_SIZES.map(s => ({ key: s, label: t(GRAPH_SIZE_KEYS[s]), disabled }))}
              activeKey={state.graphSize}
              onChange={key => send({ graphSize: key as PerfOverlayGraphSize })}
            />
          </SettingRow>
        )}
      </SettingsSection>
    </div>
  );

  const displayOptions = [{ value: '', label: t('settings.perfOverlay.display.auto') }];
  for (const d of displays) {
    const name = d.number > 0 ? `${d.number}. ${d.name}` : d.name;
    displayOptions.push({ value: d.id, label: d.isPrimary ? t('settings.perfOverlay.display.primary', { name }) : name });
  }
  if (state.displayId && !displays.some(d => d.id === state.displayId)) {
    displayOptions.push({ value: state.displayId, label: t('settings.perfOverlay.display.missing') });
  }

  const positionTab = (
    <div className={styles.tabBody}>
      <SettingsSection>
        <div className={styles.anchorRow}>
          <PerfOverlayAnchorPicker
            state={state}
            store={drafts}
            label={t('settings.perfOverlay.position.label')}
            disabled={disabled}
            onChange={corner => send({ corner })}
          />
        </div>
        <SettingSelect
          label={t('settings.perfOverlay.display.label')}
          description={t('settings.perfOverlay.display.description')}
          icon={<Monitor />}
          iconLeading="subtle"
          value={state.displayId}
          options={displayOptions}
          onChange={v => send({ displayId: v })}
          menuAlign={MENU_ALIGN_END}
          disabled={disabled}
        />
        {slider('offsetX', t('settings.perfOverlay.position.offsetX'), PERF_OVERLAY_OFFSET, v => `${v}`, <MoveHorizontal />, { disabled: !usesHorizontalOffset(state.corner) })}
        {slider('offsetY', t('settings.perfOverlay.position.offsetY'), PERF_OVERLAY_OFFSET, v => `${v}`, <MoveVertical />)}
        {state.captureExclusionSupported && (
          <SettingToggle
            label={t('settings.perfOverlay.hideFromCapture.label')}
            description={t('settings.perfOverlay.hideFromCapture.description')}
            icon={<EyeOff />}
            iconLeading="subtle"
            checked={state.hideFromCapture}
            onChange={v => send({ hideFromCapture: v })}
            disabled={disabled}
          />
        )}
      </SettingsSection>
    </div>
  );

  return (
    <>
      <DeviceModal
        open={open}
        onClose={onClose}
        title={t('settings.perfOverlay.modal.title')}
        icon={<MonitorActivity />}
        roomy
      >
        <div className={styles.modal}>
          <div className={styles.previewWrap}>
            <PerfOverlayLivePreview state={state} store={drafts} />
          </div>
          {presetsSection}
          <Tabs
            ariaLabel={t('settings.perfOverlay.modal.title')}
            activeKey={tab}
            onChange={key => setTab(key as TabKey)}
            tabs={[
              { key: TAB_DATA, label: t('settings.perfOverlay.tab.data'), icon: <ListChecks size={15} /> },
              { key: TAB_LOOK, label: t('settings.perfOverlay.tab.look'), icon: <Sparkles size={15} /> },
              { key: TAB_POSITION, label: t('settings.perfOverlay.position.label'), icon: <Move size={15} /> },
            ]}
            fullWidth
          />
          {tab === TAB_DATA ? dataTab : tab === TAB_LOOK ? lookTab : positionTab}
        </div>
      </DeviceModal>

      <PromptModal
        open={saveOpen}
        title={t('settings.perfOverlay.presets.createTitle')}
        message={t('settings.perfOverlay.presets.namePrompt')}
        maxLength={PERF_OVERLAY_PRESET_NAME_MAX}
        confirmLabel={t('settings.perfOverlay.presets.save')}
        validate={v => (presetNameTaken(state.presets, v, builtInNames) ? t('settings.perfOverlay.presets.duplicateName') : null)}
        onConfirm={async v => {
          const outcome = await api.savePreset(v.trim());
          if (outcome !== 'ok') return outcomeMessage(outcome);
          setSaveOpen(false);
          return null;
        }}
        onCancel={() => setSaveOpen(false)}
      />
      <PromptModal
        open={renameTarget !== null}
        title={t('settings.perfOverlay.presets.renameTitle')}
        initialValue={renameTarget?.name ?? ''}
        maxLength={PERF_OVERLAY_PRESET_NAME_MAX}
        confirmLabel={t('settings.perfOverlay.presets.rename')}
        validate={v => (renameTarget && presetNameTaken(state.presets, v, builtInNames, renameTarget.id)
          ? t('settings.perfOverlay.presets.duplicateName') : null)}
        onConfirm={async v => {
          if (!renameTarget) return null;
          const outcome = await api.renamePreset(renameTarget.id, v.trim());
          if (outcome !== 'ok') return outcomeMessage(outcome);
          setRenameTarget(null);
          return null;
        }}
        onCancel={() => setRenameTarget(null)}
      />
      <ConfirmModal
        open={deleteTarget !== null}
        title={t('settings.perfOverlay.presets.delete')}
        message={t('settings.perfOverlay.presets.deleteConfirm', { name: deleteTarget?.name ?? '' })}
        confirmLabel={t('settings.perfOverlay.presets.delete')}
        note={deleteFailed ? t('settings.perfOverlay.presets.deleteFailed') : undefined}
        // eslint-disable-next-line i18next/no-literal-string -- enum tone value, not user-facing text
        noteTone="critical"
        confirmDisabled={deleting}
        onConfirm={() => {
          const target = deleteTarget;
          if (!target) return;
          setDeleting(true);
          void api.deletePreset(target.id).then(outcome => {
            setDeleting(false);
            // A preset already gone is the state the user asked for; the list was refreshed.
            if (outcome === 'ok' || outcome === 'gone') setDeleteTarget(null);
            else setDeleteFailed(true);
          });
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </>
  );
}
