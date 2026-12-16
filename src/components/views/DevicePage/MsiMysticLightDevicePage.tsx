import { useCallback, useEffect, useRef, useState } from 'react';
import { Unplug } from 'lucide-react';
import { ViewHeader } from '../../common/ViewHeader/ViewHeader';
import { EmptyState } from '../../common/EmptyState/EmptyState';
import { SettingSelect, SettingSlider, SettingToggle } from '../../common/SettingRow/SettingRow';
import { HsvPicker } from '../../common/HsvPicker/HsvPicker';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { InlineError } from '../../common/InlineError/InlineError';
import { LightingPageSwitch } from './LightingPageSwitch';
import { setDeviceControl } from '../../../api/devices';
import {
  getMsiMysticLightLighting,
  setMsiMysticLightLighting,
  type MsiMysticLightEffectId,
  type MsiMysticLightEffectInfo,
  type MsiMysticLightLighting,
  type MsiMysticLightLightingPatch,
} from '../../../api/msi-mystic-light';
import { useUnitPrefs } from '../../../hooks/useUiSettings';
import { useTranslation } from '../../../lib/i18n';
import { localizeNumbers } from '../../../lib/units';
import { useReportDeviceWaiting } from './deviceDetecting';
import styles from './LianLiDevicePage.module.scss';

const DEVICE_ID = 'msi-mystic-light';
const MIN_BRIGHTNESS = 1;
const MAX_BRIGHTNESS = 5;
const BRIGHTNESS_PERCENT_PER_STEP = 20;
const LIVE_DEBOUNCE_MS = 120;
const DEFAULT_COLORS = ['#ff0000', '#ff6400'] as const;

const ALLOWED_EFFECTS: ReadonlySet<string> = new Set<MsiMysticLightEffectId>([
  'off',
  'wave',
  'steady',
  'flame',
  'lightning',
  'meteor',
]);

const EFFECT_LABEL_KEYS: Record<MsiMysticLightEffectId, string> = {
  off: 'devices.msiMysticLight.effect.off',
  wave: 'devices.msiMysticLight.effect.wave',
  steady: 'devices.msiMysticLight.effect.steady',
  flame: 'devices.msiMysticLight.effect.flame',
  lightning: 'devices.msiMysticLight.effect.lightning',
  meteor: 'devices.msiMysticLight.effect.meteor',
};

const SPEED_OPTIONS = [
  { value: '0', labelKey: 'devices.msiMysticLight.speedSlow' },
  { value: '1', labelKey: 'devices.msiMysticLight.speedMedium' },
  { value: '2', labelKey: 'devices.msiMysticLight.speedFast' },
] as const;

type PatchControl = 'effect' | 'brightness' | 'speed' | 'rainbow' | 'direction' | 'colors';
type FailedControl = 'nexusControl' | PatchControl;

const PATCH_CONTROLS: readonly PatchControl[] = ['effect', 'brightness', 'speed', 'rainbow', 'direction', 'colors'];

function clampBrightness(level: number): number {
  return Math.min(MAX_BRIGHTNESS, Math.max(MIN_BRIGHTNESS, Math.round(level)));
}

function clampSpeed(level: number): number {
  return Math.min(2, Math.max(0, Math.round(level)));
}

function isAllowedEffect(id: string): id is MsiMysticLightEffectId {
  return ALLOWED_EFFECTS.has(id);
}

function defaultColorAt(index: number): string {
  return DEFAULT_COLORS[index] ?? DEFAULT_COLORS[0];
}

// Preserve all stored color slots so editing a 1-color effect never truncates a 2-color effect's second slot.
function buildColors(existing: readonly string[], minCount: number, index: number, hex: string): string[] {
  const length = Math.max(existing.length, minCount, index + 1);
  const next = Array.from({ length }, (_, i) => existing[i] ?? defaultColorAt(i));
  next[index] = hex;
  return next;
}

function copyControlValue(
  target: MsiMysticLightLighting,
  source: MsiMysticLightLighting,
  control: PatchControl,
): MsiMysticLightLighting {
  switch (control) {
    case 'effect':
      return { ...target, effect: source.effect };
    case 'brightness':
      return { ...target, brightness: source.brightness };
    case 'speed':
      return { ...target, speed: source.speed };
    case 'rainbow':
      return { ...target, rainbow: source.rainbow };
    case 'direction':
      return { ...target, direction: source.direction };
    case 'colors':
      return { ...target, colors: source.colors };
  }
}

interface MsiMysticLightDevicePageProps {
  controlDevice?: (id: string, nextEnabled: boolean) => Promise<unknown>;
  onSectionNavigate?: (section: string) => void;
}

export function MsiMysticLightDevicePage({ controlDevice, onSectionNavigate }: MsiMysticLightDevicePageProps) {
  const { t } = useTranslation();
  const { numberFormat } = useUnitPrefs();
  const [connection, setConnection] = useState<'unknown' | 'connected' | 'disconnected'>('unknown');
  useReportDeviceWaiting(connection !== 'connected');
  const [lighting, setLighting] = useState<MsiMysticLightLighting | null>(null);
  const [togglingControl, setTogglingControl] = useState(false);
  const [failedControls, setFailedControls] = useState<ReadonlySet<FailedControl>>(() => new Set());

  const aliveRef = useRef(true);
  const refreshSeqRef = useRef(0);
  const editGenRef = useRef(0);
  const controlEditGenRef = useRef<Partial<Record<PatchControl, number>>>({});
  const inFlightCountRef = useRef<Partial<Record<PatchControl, number>>>({});
  const draggingRef = useRef<Set<PatchControl>>(new Set());
  const confirmedRef = useRef<MsiMysticLightLighting | null>(null);
  const lightingRef = useRef<MsiMysticLightLighting | null>(null);
  const pendingPatchRef = useRef<MsiMysticLightLightingPatch | null>(null);
  const pendingEditGensRef = useRef<Partial<Record<PatchControl, number>>>({});
  const debounceTimerRef = useRef<number | null>(null);

  const updateLocalLighting = useCallback((updater: (prev: MsiMysticLightLighting | null) => MsiMysticLightLighting | null) => {
    setLighting(prev => {
      const next = updater(prev);
      lightingRef.current = next;
      return next;
    });
  }, []);

  const clearFailedControl = useCallback((control: FailedControl) => {
    setFailedControls(prev => {
      if (!prev.has(control)) return prev;
      const next = new Set(prev);
      next.delete(control);
      return next;
    });
  }, []);

  const refresh = useCallback(async () => {
    const seq = ++refreshSeqRef.current;
    const data = await getMsiMysticLightLighting();
    if (!aliveRef.current || seq !== refreshSeqRef.current) return;
    if (data === null) return;
    if (!data.connected) {
      confirmedRef.current = null;
      setConnection('disconnected');
      updateLocalLighting(() => null);
      return;
    }
    setConnection('connected');
    confirmedRef.current = confirmedRef.current
      ? PATCH_CONTROLS.reduce((acc, ctrl) => (
          (inFlightCountRef.current[ctrl] ?? 0) > 0
            ? copyControlValue(acc, confirmedRef.current!, ctrl)
            : acc
        ), data)
      : data;
    updateLocalLighting(prev => {
      if (!prev) return data;
      // Preserve controls currently being dragged, pending debounce, or with an in-flight PUT.
      let merged: MsiMysticLightLighting = { ...data };
      for (const ctrl of PATCH_CONTROLS) {
        if (
          draggingRef.current.has(ctrl) ||
          pendingEditGensRef.current[ctrl] !== undefined ||
          (inFlightCountRef.current[ctrl] ?? 0) > 0
        ) {
          merged = copyControlValue(merged, prev, ctrl);
        }
      }
      return merged;
    });
  }, [updateLocalLighting]);

  const flushPatch = useCallback(async () => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    const patch = pendingPatchRef.current;
    const sentGens = pendingEditGensRef.current;
    pendingPatchRef.current = null;
    pendingEditGensRef.current = {};
    if (!patch) return;

    const sentControls = Object.keys(sentGens) as PatchControl[];
    for (const ctrl of sentControls) {
      inFlightCountRef.current[ctrl] = (inFlightCountRef.current[ctrl] ?? 0) + 1;
    }

    let next: MsiMysticLightLighting | null = null;
    try {
      next = await setMsiMysticLightLighting(patch);
    } finally {
      for (const ctrl of sentControls) {
        const remaining = (inFlightCountRef.current[ctrl] ?? 1) - 1;
        if (remaining <= 0) {
          delete inFlightCountRef.current[ctrl];
        } else {
          inFlightCountRef.current[ctrl] = remaining;
        }
      }
    }

    if (!aliveRef.current) return;

    if (next === null) {
      const failedNow = sentControls.filter(
        ctrl => (controlEditGenRef.current[ctrl] ?? 0) === sentGens[ctrl],
      );
      if (failedNow.length === 0) return;

      setFailedControls(prev => {
        const updated = new Set(prev);
        for (const ctrl of failedNow) updated.add(ctrl);
        return updated;
      });
      const confirmed = confirmedRef.current;
      if (confirmed) {
        updateLocalLighting(prev => {
          if (!prev) return prev;
          let rolled = prev;
          for (const ctrl of failedNow) {
            rolled = copyControlValue(rolled, confirmed, ctrl);
          }
          return rolled;
        });
      }
      return;
    }

    if (!next.connected) {
      confirmedRef.current = null;
      setConnection('disconnected');
      updateLocalLighting(() => null);
      return;
    }

    setConnection('connected');
    confirmedRef.current = confirmedRef.current
      ? PATCH_CONTROLS.reduce<MsiMysticLightLighting>((acc, ctrl) => {
          const sentGen = sentGens[ctrl];
          if (sentGen !== undefined && (controlEditGenRef.current[ctrl] ?? 0) === sentGen) {
            return copyControlValue(acc, next, ctrl);
          }
          return acc;
        }, { ...confirmedRef.current, connected: next.connected, nexusControl: next.nexusControl, effects: next.effects })
      : next;

    setFailedControls(prev => {
      let changed = false;
      const updated = new Set(prev);
      for (const ctrl of sentControls) {
        if ((controlEditGenRef.current[ctrl] ?? 0) === sentGens[ctrl] && updated.delete(ctrl)) {
          changed = true;
        }
      }
      return changed ? updated : prev;
    });

    // Only apply response fields for controls that are not being dragged and have not been superseded by a newer edit.
    updateLocalLighting(prev => {
      if (!prev) return next;
      let merged: MsiMysticLightLighting = {
        ...prev,
        connected: next.connected,
        nexusControl: next.nexusControl,
        effects: next.effects,
      };
      for (const ctrl of sentControls) {
        const isLatest = (controlEditGenRef.current[ctrl] ?? 0) === sentGens[ctrl];
        if (isLatest && !draggingRef.current.has(ctrl)) {
          merged = copyControlValue(merged, next, ctrl);
        }
      }
      return merged;
    });
  }, [updateLocalLighting]);

  useEffect(() => {
    aliveRef.current = true;
    void refresh();
    const onFocus = () => { void refresh(); };
    window.addEventListener('focus', onFocus);
    return () => {
      aliveRef.current = false;
      window.removeEventListener('focus', onFocus);
      void flushPatch();
    };
  }, [refresh, flushPatch]);

  const schedulePatch = useCallback((control: PatchControl, patch: MsiMysticLightLightingPatch, immediate: boolean) => {
    const gen = ++editGenRef.current;
    controlEditGenRef.current[control] = gen;
    clearFailedControl(control);
    pendingPatchRef.current = { ...(pendingPatchRef.current ?? {}), ...patch };
    pendingEditGensRef.current = { ...pendingEditGensRef.current, [control]: gen };
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (immediate) {
      void flushPatch();
      return;
    }
    debounceTimerRef.current = window.setTimeout(() => {
      void flushPatch();
    }, LIVE_DEBOUNCE_MS);
  }, [clearFailedControl, flushPatch]);

  const handleNexusControlChange = useCallback(async (on: boolean) => {
    if (!lightingRef.current || togglingControl) return;
    draggingRef.current.clear();
    await flushPatch();
    if (!aliveRef.current) return;
    clearFailedControl('nexusControl');
    setTogglingControl(true);
    updateLocalLighting(prev => (prev ? { ...prev, nexusControl: on } : prev));
    try {
      const ok = controlDevice
        ? Boolean(await controlDevice(DEVICE_ID, on))
        : (await setDeviceControl(DEVICE_ID, on)) !== null;
      if (!aliveRef.current) return;
      if (!ok) {
        updateLocalLighting(prev => (prev ? { ...prev, nexusControl: !on } : prev));
        setFailedControls(prev => new Set(prev).add('nexusControl'));
        return;
      }
      await refresh();
    } catch {
      if (!aliveRef.current) return;
      updateLocalLighting(prev => (prev ? { ...prev, nexusControl: !on } : prev));
      setFailedControls(prev => new Set(prev).add('nexusControl'));
    } finally {
      if (aliveRef.current) setTogglingControl(false);
    }
  }, [togglingControl, flushPatch, clearFailedControl, updateLocalLighting, controlDevice, refresh]);

  if (connection === 'disconnected') {
    return (
      <div className={styles.page}>
        {/* eslint-disable-next-line i18next/no-literal-string -- brand + product name */}
        <ViewHeader title="MSI Mystic Light" />
        <div className={`${styles.pageBody} pageBody`}>
          <EmptyState icon={<Unplug size={40} />} title={t('devices.msiMysticLight.notConnected')} />
        </div>
      </div>
    );
  }

  const loaded = lighting !== null;
  const nexusControl = lighting?.nexusControl ?? false;
  const controlsDisabled = !loaded || nexusControl;

  const allowedEffects: MsiMysticLightEffectInfo[] = (lighting?.effects ?? []).filter(e => isAllowedEffect(e.id));
  const activeEffectId = lighting?.effect && isAllowedEffect(lighting.effect) ? lighting.effect : '';
  const selectedEffect = allowedEffects.find(e => e.id === activeEffectId) ?? null;

  const brightnessLevel = clampBrightness(lighting?.brightness ?? MAX_BRIGHTNESS);
  const speedLevel = clampSpeed(lighting?.speed ?? 1);
  const rainbowOn = lighting?.rainbow ?? false;
  const reverseDirection = lighting?.direction === 1;
  const colorCount = selectedEffect && !(selectedEffect.hasRainbow && rainbowOn) ? selectedEffect.colors : 0;

  const renderControlError = (control: FailedControl) => (
    failedControls.has(control) ? (
      <div data-settings-aside="true">
        <InlineError>{t('devices.msiMysticLight.applyFailed')}</InlineError>
      </div>
    ) : null
  );

  return (
    <div className={styles.page}>
      <ViewHeader
        // eslint-disable-next-line i18next/no-literal-string -- brand + product name
        title="MSI Mystic Light"
      />
      <div className={`${styles.pageBody} pageBody`}>
        <SettingsSection
          title={t('devices.msiMysticLight.lightingSection')}
          boxClassName={styles.sectionBox}
        >
          <LightingPageSwitch
            on={nexusControl}
            disabled={!loaded || togglingControl}
            onChange={on => { void handleNexusControlChange(on); }}
            onSectionNavigate={onSectionNavigate}
          />
          {renderControlError('nexusControl')}

          <SettingSelect
            label={t('devices.msiMysticLight.effectLabel')}
            value={activeEffectId}
            placeholder={t('devices.msiMysticLight.boardDefault')}
            onChange={v => {
              if (!lightingRef.current || !isAllowedEffect(v)) return;
              updateLocalLighting(prev => (prev ? { ...prev, effect: v } : prev));
              schedulePatch('effect', { effect: v }, true);
            }}
            options={allowedEffects.map(e => ({
              value: e.id,
              label: t(EFFECT_LABEL_KEYS[e.id]),
            }))}
            disabled={controlsDisabled}
          />
          {renderControlError('effect')}

          {selectedEffect?.hasBrightness && (
            <>
              <SettingSlider
                editable
                trackFill
                label={t('devices.msiMysticLight.brightness')}
                value={brightnessLevel * BRIGHTNESS_PERCENT_PER_STEP}
                min={MIN_BRIGHTNESS * BRIGHTNESS_PERCENT_PER_STEP}
                max={MAX_BRIGHTNESS * BRIGHTNESS_PERCENT_PER_STEP}
                step={BRIGHTNESS_PERCENT_PER_STEP}
                formatValue={v => localizeNumbers(`${v}%`, numberFormat)}
                disabled={controlsDisabled}
                onChange={(v: number, commit?: boolean) => {
                  if (!lightingRef.current) return;
                  const level = clampBrightness(v / BRIGHTNESS_PERCENT_PER_STEP);
                  updateLocalLighting(prev => (prev ? { ...prev, brightness: level } : prev));
                  // Typed edits call onChange(v, true) immediately followed by onCommit(v), so only debounce non-commit drags here.
                  if (!commit) {
                    draggingRef.current.add('brightness');
                    schedulePatch('brightness', { brightness: level }, false);
                  }
                }}
                onCommit={(v: number) => {
                  if (!lightingRef.current) return;
                  draggingRef.current.delete('brightness');
                  const level = clampBrightness(v / BRIGHTNESS_PERCENT_PER_STEP);
                  updateLocalLighting(prev => (prev ? { ...prev, brightness: level } : prev));
                  schedulePatch('brightness', { brightness: level }, true);
                }}
              />
              {renderControlError('brightness')}
            </>
          )}

          {selectedEffect?.hasSpeed && (
            <>
              <SettingSelect
                label={t('devices.msiMysticLight.speed')}
                value={String(speedLevel)}
                onChange={v => {
                  if (!lightingRef.current) return;
                  const speed = clampSpeed(Number(v));
                  updateLocalLighting(prev => (prev ? { ...prev, speed } : prev));
                  schedulePatch('speed', { speed }, true);
                }}
                options={SPEED_OPTIONS.map(opt => ({ value: opt.value, label: t(opt.labelKey) }))}
                disabled={controlsDisabled}
              />
              {renderControlError('speed')}
            </>
          )}

          {selectedEffect?.hasRainbow && (
            <>
              <SettingToggle
                label={t('devices.msiMysticLight.rainbow')}
                checked={rainbowOn}
                disabled={controlsDisabled}
                onChange={on => {
                  if (!lightingRef.current) return;
                  updateLocalLighting(prev => (prev ? { ...prev, rainbow: on } : prev));
                  schedulePatch('rainbow', { rainbow: on }, true);
                }}
              />
              {renderControlError('rainbow')}
            </>
          )}

          {selectedEffect?.hasDirection && (
            <>
              <SettingToggle
                label={t('devices.msiMysticLight.reverseDirection')}
                checked={reverseDirection}
                disabled={controlsDisabled}
                onChange={on => {
                  if (!lightingRef.current) return;
                  const direction: 0 | 1 = on ? 1 : 0;
                  updateLocalLighting(prev => (prev ? { ...prev, direction } : prev));
                  schedulePatch('direction', { direction }, true);
                }}
              />
              {renderControlError('direction')}
            </>
          )}

          {colorCount > 0 && loaded && (
            <div className={`${styles.colorBlock} ${controlsDisabled ? styles.rowDisabled : ''}`} data-settings-aside="true">
              {colorCount === 2 ? (
                <div className={styles.colorPairRow}>
                  {([0, 1] as const).map(i => (
                    <div key={i} className={styles.colorEntry}>
                      <span className={styles.colorLabel}>
                        {t('devices.msiMysticLight.colorN', { n: i + 1 })}
                      </span>
                      <HsvPicker
                        value={lighting.colors[i] ?? defaultColorAt(i)}
                        disabled={controlsDisabled}
                        onPreview={(hex: string) => {
                          const current = lightingRef.current;
                          if (!current) return;
                          draggingRef.current.add('colors');
                          const next = buildColors(current.colors, 2, i, hex);
                          updateLocalLighting(prev => (prev ? { ...prev, colors: next } : prev));
                          schedulePatch('colors', { colors: next }, false);
                        }}
                        onCommit={(hex: string) => {
                          const current = lightingRef.current;
                          if (!current) return;
                          draggingRef.current.delete('colors');
                          const next = buildColors(current.colors, 2, i, hex);
                          updateLocalLighting(prev => (prev ? { ...prev, colors: next } : prev));
                          schedulePatch('colors', { colors: next }, true);
                        }}
                      />
                    </div>
                  ))}
                </div>
              ) : (
                <div className={styles.colorEntry}>
                  <HsvPicker
                    value={lighting.colors[0] ?? defaultColorAt(0)}
                    disabled={controlsDisabled}
                    onPreview={(hex: string) => {
                      const current = lightingRef.current;
                      if (!current) return;
                      draggingRef.current.add('colors');
                      const next = buildColors(current.colors, 1, 0, hex);
                      updateLocalLighting(prev => (prev ? { ...prev, colors: next } : prev));
                      schedulePatch('colors', { colors: next }, false);
                    }}
                    onCommit={(hex: string) => {
                      const current = lightingRef.current;
                      if (!current) return;
                      draggingRef.current.delete('colors');
                      const next = buildColors(current.colors, 1, 0, hex);
                      updateLocalLighting(prev => (prev ? { ...prev, colors: next } : prev));
                      schedulePatch('colors', { colors: next }, true);
                    }}
                  />
                </div>
              )}
              {renderControlError('colors')}
            </div>
          )}
        </SettingsSection>
      </div>
    </div>
  );
}
