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

type FailedControl = 'nexusControl' | 'effect' | 'brightness' | 'speed' | 'rainbow' | 'direction' | 'colors';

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

function buildColors(existing: readonly string[], count: number, index: number, hex: string): string[] {
  const next = Array.from({ length: count }, (_, i) => existing[i] ?? defaultColorAt(i));
  next[index] = hex;
  return next;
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
  const [failedControl, setFailedControl] = useState<FailedControl | null>(null);

  const aliveRef = useRef(true);
  const seqRef = useRef(0);
  const pendingPatchRef = useRef<MsiMysticLightLightingPatch | null>(null);
  const pendingControlRef = useRef<FailedControl | null>(null);
  const debounceTimerRef = useRef<number | null>(null);

  const cancelPending = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    pendingPatchRef.current = null;
    pendingControlRef.current = null;
  }, []);

  const refresh = useCallback(async () => {
    const seq = ++seqRef.current;
    const data = await getMsiMysticLightLighting();
    if (!aliveRef.current || seq !== seqRef.current) return;
    if (data === null) return;
    if (!data.connected) {
      setConnection('disconnected');
      setLighting(null);
      return;
    }
    setConnection('connected');
    setLighting(data);
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    void refresh();
    const onFocus = () => { void refresh(); };
    window.addEventListener('focus', onFocus);
    return () => {
      aliveRef.current = false;
      window.removeEventListener('focus', onFocus);
      cancelPending();
    };
  }, [refresh, cancelPending]);

  const flushPatch = useCallback(async () => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    const patch = pendingPatchRef.current;
    const control = pendingControlRef.current;
    pendingPatchRef.current = null;
    pendingControlRef.current = null;
    if (!patch) return;

    const seq = ++seqRef.current;
    const next = await setMsiMysticLightLighting(patch);
    if (!aliveRef.current) return;
    if (next === null) {
      if (seq === seqRef.current) setFailedControl(control);
      return;
    }
    if (seq === seqRef.current) {
      setFailedControl(null);
      if (!next.connected) {
        setConnection('disconnected');
        setLighting(null);
      } else {
        setConnection('connected');
        setLighting(next);
      }
    }
  }, []);

  const schedulePatch = useCallback((control: FailedControl, patch: MsiMysticLightLightingPatch, immediate: boolean) => {
    setFailedControl(prev => (prev === control ? null : prev));
    pendingPatchRef.current = { ...(pendingPatchRef.current ?? {}), ...patch };
    pendingControlRef.current = control;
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
  }, [flushPatch]);

  const handleNexusControlChange = useCallback(async (on: boolean) => {
    if (!lighting || togglingControl) return;
    cancelPending();
    setFailedControl(null);
    setTogglingControl(true);
    setLighting(prev => (prev ? { ...prev, nexusControl: on } : prev));
    try {
      const ok = controlDevice
        ? Boolean(await controlDevice(DEVICE_ID, on))
        : (await setDeviceControl(DEVICE_ID, on)) !== null;
      if (!aliveRef.current) return;
      if (!ok) {
        setLighting(prev => (prev ? { ...prev, nexusControl: !on } : prev));
        setFailedControl('nexusControl');
        return;
      }
      await refresh();
    } catch {
      if (!aliveRef.current) return;
      setLighting(prev => (prev ? { ...prev, nexusControl: !on } : prev));
      setFailedControl('nexusControl');
    } finally {
      if (aliveRef.current) setTogglingControl(false);
    }
  }, [lighting, togglingControl, cancelPending, controlDevice, refresh]);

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
    failedControl === control ? (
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
              if (!lighting || !isAllowedEffect(v)) return;
              setLighting(prev => (prev ? { ...prev, effect: v } : prev));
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
                ariaLabel={t('devices.msiMysticLight.brightnessAria')}
                disabled={controlsDisabled}
                onChange={(v: number, commit?: boolean) => {
                  if (!lighting) return;
                  const level = clampBrightness(v / BRIGHTNESS_PERCENT_PER_STEP);
                  setLighting(prev => (prev ? { ...prev, brightness: level } : prev));
                  // Typed edits call onChange(v, true) immediately followed by onCommit(v), so only debounce non-commit drags here.
                  if (!commit) {
                    schedulePatch('brightness', { brightness: level }, false);
                  }
                }}
                onCommit={(v: number) => {
                  if (!lighting) return;
                  const level = clampBrightness(v / BRIGHTNESS_PERCENT_PER_STEP);
                  setLighting(prev => (prev ? { ...prev, brightness: level } : prev));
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
                  if (!lighting) return;
                  const speed = clampSpeed(Number(v));
                  setLighting(prev => (prev ? { ...prev, speed } : prev));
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
                  if (!lighting) return;
                  setLighting(prev => (prev ? { ...prev, rainbow: on } : prev));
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
                  if (!lighting) return;
                  const direction: 0 | 1 = on ? 1 : 0;
                  setLighting(prev => (prev ? { ...prev, direction } : prev));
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
                        onPreview={(hex: string) => {
                          const next = buildColors(lighting.colors, 2, i, hex);
                          setLighting(prev => (prev ? { ...prev, colors: next } : prev));
                          schedulePatch('colors', { colors: next }, false);
                        }}
                        onCommit={(hex: string) => {
                          const next = buildColors(lighting.colors, 2, i, hex);
                          setLighting(prev => (prev ? { ...prev, colors: next } : prev));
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
                    onPreview={(hex: string) => {
                      const next = buildColors(lighting.colors, 1, 0, hex);
                      setLighting(prev => (prev ? { ...prev, colors: next } : prev));
                      schedulePatch('colors', { colors: next }, false);
                    }}
                    onCommit={(hex: string) => {
                      const next = buildColors(lighting.colors, 1, 0, hex);
                      setLighting(prev => (prev ? { ...prev, colors: next } : prev));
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
