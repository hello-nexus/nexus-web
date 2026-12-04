import { useCallback, useEffect, useState } from 'react';
import { Plus, RotateCcw } from 'lucide-react';
import { DeviceModal } from '../../common/DeviceModal/DeviceModal';
import { Button } from '../../common/Button/Button';
import { ChipGroup } from '../../common/ChipGroup/ChipGroup';
import { ConfirmModal } from '../../common/ConfirmModal/ConfirmModal';
import { HoverTooltip } from '../../common/HoverTooltip/HoverTooltip';
import { PromptModal } from '../../common/PromptModal/PromptModal';
import { SettingRow, SettingSelect, SettingToggle } from '../../common/SettingRow/SettingRow';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { MonitorActivity } from '../../icons/monitorActivityIcon';
import {
  PERF_OVERLAY_PRESET_CAP, PERF_OVERLAY_PRESET_NAME_MAX,
  type PerfOverlayGraphSize, type PerfOverlayLayout,
  type PerfOverlayPart, type PerfOverlayPatch, type PerfOverlayPreset,
} from '../../../api/perfOverlay';
import { fetchDisplayTopology, type TopologyDisplay } from '../../../api/displays';
import { useTranslation } from '../../../lib/i18n';
import {
  builtInFirst, PERF_OVERLAY_CORNERS, PERF_OVERLAY_OFFSET, PERF_OVERLAY_OPACITY, PERF_OVERLAY_SCALE, presetNameKey,
  presetNameTaken, usesHorizontalOffset,
} from './perfOverlayMetrics';
import type { PerfOverlayApi, PresetOutcome } from './usePerfOverlay';
import { PerfOverlayColorButton } from './PerfOverlayColorButton';
import { PerfOverlayDrafts, type NumberDraftKey } from './perfOverlayDrafts';
import { PerfOverlayDataList } from './PerfOverlayDataList';
import { PerfOverlayDraftSlider } from './PerfOverlayDraftSlider';
import { usePerfOverlaySources } from './usePerfOverlaySources';
import { usePerfOverlayEditing } from './usePerfOverlayEditing';
import { PerfOverlayPresetCard } from './PerfOverlayPresetCard';
import styles from './PerfOverlayModal.module.scss';

const DRAFT_VALUE_COLOR = 'valueColor';
const DRAFT_LABEL_COLOR = 'labelColor';
const MENU_ALIGN_END = 'end' as const;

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
 * The overlay's personalization modal: preset cards across the top, then Position and Look on the left and Data on the right. The real overlay on the
 * desktop is the preview. Every control sends its change at once; sliders send on release, so the service sees one write per gesture.
 */
export function PerfOverlayModal({ open, onClose, api, serviceOnline }: ModalProps) {
  const { t } = useTranslation();
  const { state, apply } = api;
  const [displays, setDisplays] = useState<TopologyDisplay[]>([]);
  // Control values mid-gesture, so a slider thumb, a swatch and the position map follow a drag; the service hears only the release.
  const [drafts] = useState(() => new PerfOverlayDrafts());
  const [saveOpen, setSaveOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<PerfOverlayPreset | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PerfOverlayPreset | null>(null);
  const [deleteFailed, setDeleteFailed] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [resetPart, setResetPart] = useState<PerfOverlayPart | null>(null);
  const [resetFailed, setResetFailed] = useState(false);
  const [resetting, setResetting] = useState(false);
  const onSelectPreset = useCallback((id: string) => { void apply({ preset: id }); }, [apply]);
  const turnOverlayOn = useCallback(() => { void apply({ enabled: true }); }, [apply]);
  usePerfOverlayEditing(open, serviceOnline, state ? state.enabled : null, turnOverlayOn);
  const { sources } = usePerfOverlaySources(open, serviceOnline);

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

  // A built-in shows its localized default until the user names it; a name they set is shown verbatim.
  const defaultName = (p: PerfOverlayPreset) => {
    const key = presetNameKey(p.id);
    return key ? t(key) : p.id;
  };
  const presetName = (p: PerfOverlayPreset) => (p.name ? p.name : defaultName(p));
  const namesExcept = (id: string | null) => state.presets.filter(p => p.id !== id).map(presetName);
  const userCount = state.presets.filter(p => !p.builtIn).length;
  const atCap = userCount >= PERF_OVERLAY_PRESET_CAP;

  const slider = (
    key: NumberDraftKey, label: string, range: { min: number; max: number; step: number },
    format: (v: number) => string, opts: { nested?: boolean; disabled?: boolean; description?: string } = {},
  ) => (
    <PerfOverlayDraftSlider
      store={drafts}
      draftKey={key}
      label={label}
      range={range}
      value={state[key]}
      format={format}
      disabled={disabled || opts.disabled === true}
      {...(opts.nested ? { nested: true } : {})}
      {...(opts.description ? { description: opts.description } : {})}
      onCommit={v => send({ [key]: v })}
    />
  );

  const outcomeMessage = (outcome: PresetOutcome): string => {
    switch (outcome) {
      case 'cap': return t('settings.perfOverlay.presets.capReached', { max: PERF_OVERLAY_PRESET_CAP });
      case 'badName': return t('settings.perfOverlay.presets.badName', { max: PERF_OVERLAY_PRESET_NAME_MAX });
      case 'gone': return t('settings.perfOverlay.presets.gone');
      default: return t('settings.perfOverlay.presets.saveFailed');
    }
  };
  const openDelete = (p: PerfOverlayPreset) => { setDeleteFailed(false); setDeleteTarget(p); };

  const selectedPreset = state.presets.find(p => p.id === state.preset);

  const addTile = (
    <span className={styles.addTileSlot}>
      <button type="button" className={styles.addTile} disabled={disabled || atCap} onClick={() => setSaveOpen(true)}>
        <Plus size={18} aria-hidden />
        <span>{t('settings.perfOverlay.presets.createTitle')}</span>
      </button>
    </span>
  );

  const presetsSection = (
    <SettingsSection title={t('settings.perfOverlay.presets.label')} boxClassName={styles.presetsBox}>
      <div className={styles.cards}>
        {builtInFirst(state.presets).map(p => (
          <PerfOverlayPresetCard
            key={p.id}
            preset={p}
            name={presetName(p)}
            selected={state.preset === p.id}
            disabled={disabled}
            onSelect={onSelectPreset}
            onRename={setRenameTarget}
            onDelete={openDelete}
          />
        ))}
        {atCap
          ? <HoverTooltip body={t('settings.perfOverlay.presets.capReached', { max: PERF_OVERLAY_PRESET_CAP })}>{addTile}</HoverTooltip>
          : addTile}
      </div>
    </SettingsSection>
  );

  const resetMessageKey: Record<PerfOverlayPart, string> = {
    data: 'settings.perfOverlay.reset.confirmData',
    look: 'settings.perfOverlay.reset.confirmLook',
    position: 'settings.perfOverlay.reset.confirmPosition',
  };
  // Data and Look belong to the selected preset, so a saved preset (nothing shipped to restore) has no reset for them.
  const canReset = (part: PerfOverlayPart) => part === 'position' || selectedPreset?.builtIn === true;
  const resetButton = (part: PerfOverlayPart) => (canReset(part) ? (
    <Button
      type="button" tone="ghost" size="sm" icon={<RotateCcw size={14} />}
      disabled={disabled || !state.resettable[part]}
      onClick={() => { setResetFailed(false); setResetPart(part); }}
    >
      {t('settings.perfOverlay.presets.resetDefaults')}
    </Button>
  ) : null);
  const resetFooter = (part: PerfOverlayPart) => {
    const button = resetButton(part);
    return button ? <div className={styles.containerFooter}>{button}</div> : undefined;
  };

  const hasGraph = state.items.some(i => i.show === 'graph');
  const lookSection = (
      <SettingsSection title={t('settings.perfOverlay.tab.look')} footer={resetFooter('look')}>
        <SettingRow label={t('settings.perfOverlay.look.layout')} disabled={disabled}>
          <ChipGroup
            ariaLabel={t('settings.perfOverlay.look.layout')}
            options={(['stacked', 'strip'] as const).map(l => ({
              key: l, label: t(LAYOUT_KEYS[l]), disabled,
            }))}
            activeKey={state.layout}
            onChange={key => send({ layout: key as PerfOverlayLayout })}
          />
        </SettingRow>
        <SettingRow label={t('settings.perfOverlay.look.valueColor')} disabled={disabled}>
          <PerfOverlayColorButton
            store={drafts}
            draftKey={DRAFT_VALUE_COLOR}
            value={state.valueColor}
            ariaLabel={t('settings.perfOverlay.look.valueColor')}
            onCommit={hex => send({ valueColor: hex })}
            disabled={disabled}
          />
        </SettingRow>
        <SettingRow label={t('settings.perfOverlay.look.labelColor')} disabled={disabled}>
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
          checked={state.outline}
          onChange={v => send({ outline: v })}
          disabled={disabled}
        />
        {slider('plateOpacity', t('settings.perfOverlay.plate.label'), PERF_OVERLAY_OPACITY, v => `${v}%`)}
        <SettingToggle
          label={t('settings.perfOverlay.look.warning')}
          description={t('settings.perfOverlay.look.warningDescription')}
          checked={state.thresholdColors}
          onChange={v => send({ thresholdColors: v })}
          disabled={disabled}
        />
        {hasGraph && (
          <SettingRow label={t('settings.perfOverlay.look.graphSize')} disabled={disabled}>
            <ChipGroup
              ariaLabel={t('settings.perfOverlay.look.graphSize')}
              options={GRAPH_SIZES.map(s => ({ key: s, label: t(GRAPH_SIZE_KEYS[s]), disabled }))}
              activeKey={state.graphSize}
              onChange={key => send({ graphSize: key as PerfOverlayGraphSize })}
            />
          </SettingRow>
        )}
      </SettingsSection>
  );

  const displayOptions = [{ value: '', label: t('settings.perfOverlay.display.auto') }];
  for (const d of displays) {
    const name = d.number > 0 ? `${d.number}. ${d.name}` : d.name;
    displayOptions.push({ value: d.id, label: d.isPrimary ? t('settings.perfOverlay.display.primary', { name }) : name });
  }
  if (state.displayId && !displays.some(d => d.id === state.displayId)) {
    displayOptions.push({ value: state.displayId, label: t('settings.perfOverlay.display.missing') });
  }

  const positionSection = (
      <SettingsSection title={t('settings.perfOverlay.position.label')} footer={resetFooter('position')}>
        <SettingSelect
          label={t('settings.perfOverlay.display.label')}
          description={t('settings.perfOverlay.display.description')}
          value={state.displayId}
          options={displayOptions}
          onChange={v => send({ displayId: v })}
          menuAlign={MENU_ALIGN_END}
          disabled={disabled}
        />
        <SettingSelect
          label={t('settings.perfOverlay.position.anchor')}
          value={state.corner}
          options={PERF_OVERLAY_CORNERS.map(c => ({ value: c.value, label: t(c.labelKey) }))}
          onChange={v => { const corner = PERF_OVERLAY_CORNERS.find(c => c.value === v)?.value; if (corner) send({ corner }); }}
          menuAlign={MENU_ALIGN_END}
          disabled={disabled}
        />
        {slider('offsetX', t('settings.perfOverlay.position.offsetX'), PERF_OVERLAY_OFFSET, v => `${v}%`, { disabled: !usesHorizontalOffset(state.corner), description: t('settings.perfOverlay.position.offsetHint') })}
        {slider('offsetY', t('settings.perfOverlay.position.offsetY'), PERF_OVERLAY_OFFSET, v => `${v}%`)}
        {slider('scalePercent', t('settings.perfOverlay.size.label'), PERF_OVERLAY_SCALE, v => `${v}%`)}
        {state.captureExclusionSupported && (
          <SettingToggle
            label={t('settings.perfOverlay.hideFromCapture.label')}
            description={t('settings.perfOverlay.hideFromCapture.description')}
            checked={state.hideFromCapture}
            onChange={v => send({ hideFromCapture: v })}
            disabled={disabled}
          />
        )}
      </SettingsSection>
  );

  return (
    <>
      <DeviceModal
        open={open}
        onClose={onClose}
        title={t('settings.perfOverlay.modal.title')}
        icon={<MonitorActivity />}
        xlarge
      >
        <div className={styles.modal}>
          {presetsSection}
          <div className={styles.columns}>
            <div className={styles.column}>
              {positionSection}
              {lookSection}
            </div>
            <div className={styles.column}>
              <PerfOverlayDataList
                state={state}
                sources={sources}
                store={drafts}
                disabled={disabled}
                send={send}
                reset={resetButton('data')}
              />
            </div>
          </div>
        </div>
      </DeviceModal>

      <PromptModal
        open={saveOpen}
        title={t('settings.perfOverlay.presets.createTitle')}
        message={t('settings.perfOverlay.presets.namePrompt')}
        maxLength={PERF_OVERLAY_PRESET_NAME_MAX}
        confirmLabel={t('settings.perfOverlay.presets.save')}
        validate={v => (presetNameTaken(namesExcept(null), v) ? t('settings.perfOverlay.presets.duplicateName') : null)}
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
        {...(renameTarget?.builtIn ? { message: t('settings.perfOverlay.presets.renameDefaultHint') } : {})}
        initialValue={renameTarget ? presetName(renameTarget) : ''}
        maxLength={PERF_OVERLAY_PRESET_NAME_MAX}
        allowEmpty={renameTarget?.builtIn === true}
        confirmLabel={t('settings.perfOverlay.presets.rename')}
        validate={v => (renameTarget && presetNameTaken(namesExcept(renameTarget.id), v)
          ? t('settings.perfOverlay.presets.duplicateName') : null)}
        onConfirm={async v => {
          if (!renameTarget) return null;
          const typed = v.trim();
          // Empty, or just the default text, means "use the default name" for a built-in.
          const name = renameTarget.builtIn && typed === defaultName(renameTarget) ? '' : typed;
          const outcome = await api.renamePreset(renameTarget.id, name);
          if (outcome !== 'ok') return outcomeMessage(outcome);
          setRenameTarget(null);
          return null;
        }}
        onCancel={() => setRenameTarget(null)}
      />
      <ConfirmModal
        open={resetPart !== null}
        title={t('settings.perfOverlay.presets.resetDefaults')}
        message={resetPart ? t(resetMessageKey[resetPart], { name: selectedPreset ? presetName(selectedPreset) : '' }) : ''}
        confirmLabel={t('settings.perfOverlay.presets.resetDefaults')}
        note={resetFailed ? t('settings.perfOverlay.presets.resetFailed') : undefined}
        // eslint-disable-next-line i18next/no-literal-string -- enum tone value, not user-facing text
        noteTone="critical"
        confirmDisabled={resetting}
        onConfirm={() => {
          const part = resetPart;
          if (!part) return;
          setResetting(true);
          void api.resetPart(part).then(outcome => {
            setResetting(false);
            if (outcome === 'ok') setResetPart(null);
            else setResetFailed(true);
          });
        }}
        onCancel={() => setResetPart(null)}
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
