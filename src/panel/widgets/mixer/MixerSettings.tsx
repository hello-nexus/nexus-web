import { useRef, useState } from 'react';
import { GripVertical } from 'lucide-react';
import { useTranslation } from '../../../lib/i18n';
import { useAudioDevices } from '../../../hooks/useAudioDevices';
import { useAudioMixer } from '../../../hooks/useAudioMixer';
import { useSystemVolume } from '../../../hooks/useSystemVolume';
import { MAX_PRESETS, MAX_PRESET_NAME, presetNameTaken, type AudioDevice, type AudioSession } from '../../../api/mixer';
import { Toggle } from '../../../components/common/Toggle/Toggle';
import { AudioMixerIds } from './mixerIds';
import { MASTER_SLIDER_ID, orderSliders, readIdList } from './mixerSliders';
import { SortableList } from '../../../components/common/SortableList/SortableList';
import { MixerPresetRow } from './MixerPresetRow';
import styles from './MixerSettings.module.scss';
import type { WidgetSettingsProps } from '../types';
import {
  SettingsActions,
  SettingsButton,
  SettingsHint,
  SettingsInput,
  SettingsRow,
  SettingsSection,
  SettingsToggle,
} from '../common/SettingsRow/SettingsRow';
import { useCanEditFreeText } from '../common/usePanelKeyboard';

export function MixerSettings({ widget, surface, desktopEditor, onUpdate }: WidgetSettingsProps) {
  const { t } = useTranslation();
  const devices = useAudioDevices(true);
  const mixer = useAudioMixer(true, devices.refresh);
  const volume = useSystemVolume(true);
  const [name, setName] = useState('');
  const [includeMaster, setIncludeMaster] = useState(true);
  const [includeDevices, setIncludeDevices] = useState(true);
  const [busy, setBusy] = useState(false);
  const [renameCollision, setRenameCollision] = useState('');
  const [saveFailed, setSaveFailed] = useState(false);
  const atLimit = mixer.presets.length >= MAX_PRESETS;
  // Presets are picked by name on the tile, so the service refuses a duplicate;
  // catching it here is what keeps Save from offering a write that cannot land.
  const nameTaken = presetNameTaken(mixer.presets, name);

  const showMaster = (widget.config?.showMaster as boolean | undefined) ?? true;
  // Stored as hideIdle so a widget saved before the toggle turned positive keeps its choice.
  const showIdle = !((widget.config?.hideIdle as boolean | undefined) ?? false);
  const showLabels = (widget.config?.showLabels as boolean | undefined) ?? true;
  const showOutput = (widget.config?.showOutput as boolean | undefined) ?? true;
  const showPresets = (widget.config?.showPresets as boolean | undefined) ?? true;
  // A preset needs a typed name, so creation is offered only where a keyboard
  // exists. Applying and deleting stay available on every surface. The shared
  // helper also covers the native shell, which a surface test alone misses.
  const canName = useCanEditFreeText(surface ?? 'desktop', desktopEditor);

  const renamePreset = (id: string, next: string) => {
    if (presetNameTaken(mixer.presets, next, id)) {
      setRenameCollision(next);
      return;
    }
    setRenameCollision('');
    void mixer.renamePreset(id, next);
  };

  const savePreset = async () => {
    const trimmed = name.trim();
    if (trimmed.length === 0 || busy || nameTaken || atLimit) return;
    setBusy(true);
    try {
      // Keep the typed name when the service refuses: clearing it unconditionally
      // threw away the user's input with nothing to show for it.
      const saved = await mixer.savePreset({ name: trimmed, includeMaster, includeDevices });
      setSaveFailed(!saved);
      if (saved) setName('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <SettingsSection title={t('panel.widget.mixer.settings.display')}>
        <SettingsToggle
          label={t('panel.widget.mixer.settings.showIdle')}
          description={t('panel.widget.mixer.settings.showIdleHint')}
          checked={showIdle}
          onChange={value => onUpdate({ hideIdle: !value })}
        />
        <SettingsToggle
          label={t('panel.widget.mixer.settings.showLabels')}
          checked={showLabels}
          onChange={value => onUpdate({ showLabels: value })}
        />
        <SettingsToggle
          label={t('panel.widget.mixer.settings.showOutput')}
          checked={showOutput}
          onChange={value => onUpdate({ showOutput: value })}
        />
        <SettingsToggle
          label={t('panel.widget.mixer.settings.showPresets')}
          checked={showPresets}
          onChange={value => onUpdate({ showPresets: value })}
        />
      </SettingsSection>

      <SliderOrder
        sessions={mixer.sessions}
        showMaster={showMaster}
        order={readIdList(widget.config?.sliderOrder)}
        hidden={readIdList(widget.config?.hiddenSliders)}
        onUpdate={onUpdate}
      />

      <DeviceOrder
        title={t('panel.widget.mixer.settings.outputOrder')}
        devices={devices.outputs}
        onReorder={ids => devices.reorderDevices('output', ids)}
      />
      <DeviceOrder
        title={t('panel.widget.mixer.settings.inputOrder')}
        devices={devices.inputs}
        onReorder={ids => devices.reorderDevices('input', ids)}
      />

      <SettingsSection title={t('panel.widget.mixer.settings.memory')}>
        <SettingsToggle
          label={t('panel.widget.mixer.settings.sticky')}
          description={t('panel.widget.mixer.settings.stickyHint')}
          checked={mixer.stickyLevels}
          onChange={mixer.setSticky}
        />
        <SettingsActions>
          <SettingsButton variant="muted" onClick={mixer.clearLevels}>
            {t('panel.widget.mixer.settings.clearLevels')}
          </SettingsButton>
        </SettingsActions>
      </SettingsSection>

      {canName && (
        <SettingsSection title={t('panel.widget.mixer.settings.presetOptions')}>
          <SettingsToggle
            label={t('panel.widget.mixer.settings.includeMaster')}
            checked={includeMaster}
            onChange={setIncludeMaster}
          />
          <SettingsToggle
            label={t('panel.widget.mixer.settings.includeDevices')}
            checked={includeDevices}
            onChange={setIncludeDevices}
          />
        </SettingsSection>
      )}

      <SettingsSection
        title={t('panel.widget.mixer.settings.presets')}
        description={mixer.presets.length === 0 ? t('panel.widget.mixer.settings.noPresets') : undefined}
      >
        {renameCollision.length > 0 && (
          <SettingsHint tone="warning">
            {t('panel.widget.mixer.settings.duplicateName', { name: renameCollision })}
          </SettingsHint>
        )}
        {mixer.presets.map(preset => (
          <MixerPresetRow
            key={preset.id}
            preset={preset}
            sessions={mixer.sessions}
            masterVolume={volume.state.volume}
            outputDeviceId={devices.activeOutput?.id ?? ''}
            inputDeviceId={devices.activeInput?.id ?? ''}
            editable={canName}
            onApply={() => { void mixer.applyPreset(preset.id).then(devices.refresh); }}
            onUpdate={() => { void mixer.savePreset({
              id: preset.id,
              name: preset.name,
              // The Preset options toggles govern every save, new or existing.
              // Deriving them from what the preset already holds instead meant
              // one saved before endpoints existed could never gain them.
              includeMaster,
              includeDevices,
            }); }}
            onRename={next => renamePreset(preset.id, next)}
            onDelete={() => { void mixer.deletePreset(preset.id); }}
          />
        ))}

        {canName ? (
          <>
            <SettingsRow label={t('panel.widget.mixer.settings.presetName')}>
              <SettingsInput
                type="text"
                value={name}
                maxLength={MAX_PRESET_NAME}
                onChange={e => { setName(e.target.value); setSaveFailed(false); }}
                onKeyDown={e => { if (e.key === 'Enter') void savePreset(); }}
              />
            </SettingsRow>
            <SettingsHint tone={nameTaken || saveFailed ? 'warning' : undefined}>
              {nameTaken
                ? t('panel.widget.mixer.settings.duplicateName', { name: name.trim() })
                : saveFailed
                  ? t('panel.widget.mixer.settings.saveFailed')
                  : atLimit
                    ? t('panel.widget.mixer.settings.presetLimit')
                    : t(captureHintKey(includeMaster, includeDevices))}
            </SettingsHint>
            <SettingsActions>
              <SettingsButton
                disabled={name.trim().length === 0 || busy || atLimit || nameTaken}
                onClick={() => { void savePreset(); }}
              >
                {t('panel.widget.mixer.settings.saveCurrent')}
              </SettingsButton>
            </SettingsActions>
          </>
        ) : (
          <SettingsHint>{t('panel.widget.mixer.settings.addFromDashboard')}</SettingsHint>
        )}
      </SettingsSection>
    </>
  );
}

/** Master and every known app: a show switch each, dragged into the order the tile pages through. */
function SliderOrder({ sessions, showMaster, order, hidden, onUpdate }: {
  sessions: AudioSession[];
  showMaster: boolean;
  order: string[];
  hidden: string[];
  onUpdate: WidgetSettingsProps['onUpdate'];
}) {
  const { t } = useTranslation();
  // An app that quits mid-drag keeps its name on the overlay and the aria label.
  const names = useRef(new Map<string, string>());
  names.current.set(MASTER_SLIDER_ID, t('panel.widget.mixer.master'));
  for (const s of sessions) {
    names.current.set(s.id, s.id === AudioMixerIds.SystemSounds ? t('panel.widget.mixer.systemSounds') : s.name);
  }
  const nameOf = (id: string) => names.current.get(id) ?? '';
  const ids = orderSliders([MASTER_SLIDER_ID, ...sessions.map(s => s.id)], order);
  const shown = (id: string) => (id === MASTER_SLIDER_ID ? showMaster : !hidden.includes(id));
  const setShown = (id: string, value: boolean) => {
    if (id === MASTER_SLIDER_ID) {
      onUpdate({ showMaster: value });
      return;
    }
    onUpdate({ hiddenSliders: value ? hidden.filter(h => h !== id) : [...hidden, id] });
  };
  // Saved ids of apps not running now move to the end, so a reorder never forgets them.
  const reorder = (next: string[]) => onUpdate({ sliderOrder: [...next, ...order.filter(id => !next.includes(id))] });
  const title = t('panel.widget.mixer.settings.sliders');
  return (
    <SettingsSection title={title} description={t('panel.widget.mixer.settings.slidersHint')}>
      <SortableList
        opaqueOverlay
        ariaLabel={title}
        ids={ids}
        onReorder={reorder}
        renderRow={(id, a) => (
          <div
            ref={a.ref}
            style={a.style}
            className={`${styles.orderRow} ${a.isDragging ? a.placeholderClassName : ''}`}
          >
            <span
              className={styles.orderHandle}
              {...a.attributes}
              {...a.listeners}
              aria-label={t('panel.widget.mixer.aria.moveDevice', { name: nameOf(id) })}
            >
              <GripVertical size={18} strokeWidth={2} />
            </span>
            <span className={styles.orderName}>{nameOf(id)}</span>
            <Toggle
              checked={shown(id)}
              onChange={value => setShown(id, value)}
              ariaLabel={t('panel.widget.mixer.aria.showSlider', { name: nameOf(id) })}
            />
          </div>
        )}
      />
    </SettingsSection>
  );
}

/** Drag order of the plugged-in devices; with fewer than two there is nothing to order, so no section. */
function DeviceOrder({ title, devices, onReorder }: {
  title: string;
  devices: AudioDevice[];
  onReorder: (ids: string[]) => void;
}) {
  const { t } = useTranslation();
  // A device unplugged mid-drag keeps its name on the overlay and the aria label.
  const names = useRef(new Map<string, string>());
  for (const d of devices) names.current.set(d.id, d.name);
  if (devices.length < 2) return null;
  const nameOf = (id: string) => names.current.get(id) ?? '';
  return (
    <SettingsSection title={title} description={t('panel.widget.mixer.settings.orderHint')}>
      <SortableList
        opaqueOverlay
        ariaLabel={title}
        ids={devices.map(d => d.id)}
        onReorder={onReorder}
        renderRow={(id, a) => (
          <div
            ref={a.ref}
            style={a.style}
            className={`${styles.orderRow} ${a.isDragging ? a.placeholderClassName : ''}`}
          >
            <span
              className={styles.orderHandle}
              {...a.attributes}
              {...a.listeners}
              aria-label={t('panel.widget.mixer.aria.moveDevice', { name: nameOf(id) })}
            >
              <GripVertical size={18} strokeWidth={2} />
            </span>
            <span className={styles.orderName}>{nameOf(id)}</span>
          </div>
        )}
      />
    </SettingsSection>
  );
}

/** App levels are always captured; the toggles only add the master and the endpoints. */
function captureHintKey(includeMaster: boolean, includeDevices: boolean): string {
  if (includeMaster && includeDevices) return 'panel.widget.mixer.settings.saveHintAll';
  if (includeMaster) return 'panel.widget.mixer.settings.saveHintMaster';
  if (includeDevices) return 'panel.widget.mixer.settings.saveHintDevices';
  return 'panel.widget.mixer.settings.saveHintApps';
}

export default MixerSettings;
