import { memo } from 'react';
import { useTranslation } from '../../../../lib/i18n';
import { EFFECTS, categoryOf, type EffectDef, type EffectState, type EffectTemplateBundle } from '../../../../types/lighting';
import { useShaderParams } from '../../../../hooks/useShaderParams';
import { clampToSpec } from '../../../../lib/shaderParams';
import { isCustomEffectKey } from '../../../../api/customEffects';
import { cachedAnimateDefaults } from '../../../../api/lighting';
import { cleanBinding, effectiveBinding, sensorBindingsEqual, type SensorBinding, type SensorUniform } from '../../../../lib/sensorBinding';
import { Slider } from '../../../../components/common/Slider/Slider';
import { Select } from '../../../../components/common/Select/Select';
import { SensorBindingEditor } from '../../monitoring/picker/SensorBindingEditor';
import { ParamToggle } from './ParamToggle';
import { secondsDisplay } from '../secondsDisplay';
import { PaletteRing } from '../../../../components/common/PaletteRing/PaletteRing';
import { EffectTemplateSelector } from '../../../../components/common/EffectTemplateSelector/EffectTemplateSelector';
import { HoverTooltip } from '../../../../components/common/HoverTooltip/HoverTooltip';
import { StaticColorSlots, slotHex } from './StaticColorSlots';
import { ParamColor } from './ParamColor';
import { hexToHsv } from '../../../../lib/settings';
import styles from '../LightingPage.module.scss';

/** value clamped to [min, max] for display, in the slider's own units. */
function clampDisplay(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Body of the animate-effect controls: preset swatches row, palette ring,
 * slider stack, and scoped reset footer. Rendered directly in the right-pane
 * Effect tab and wrapped in the slide-drawer shell used by FullscreenShader.
 * All slider state flows up through the same onChange/onCommit/onReset handlers
 * so the two mount points share a single React state tree.
 */
export const EffectControls = memo(function EffectControls({
  effect, state, bundle,
  onTemplateSelect, canReset,
  onChange, onCommit, onReset,
  rgbActiveSlot, panelSlots, staticMode, customDef, noPresets,
}: {
  effect: string;
  /** Definition for a custom (Shader Studio) effect, which is not in EFFECTS. */
  customDef?: EffectDef;
  state: EffectState;
  bundle: EffectTemplateBundle;
  onTemplateSelect: (idx: number) => void;
  canReset: boolean;
  onChange: (patch: Partial<EffectState>, commit?: boolean) => void;
  onCommit: () => void;
  onReset: () => void;
  /** Preset slot live on the RGB hardware (bulb badge). Panels only. */
  rgbActiveSlot?: number | null;
  /** Preset slots used as a background by ≥1 panel (panel badge). Panels only. */
  panelSlots?: Set<number> | null;
  /** Static mode: no speed control, and patterns gain a hex colour entry. */
  staticMode?: boolean;
  /** Hides the preset row, for an effect with no saved presets (a Marketplace preview). */
  noPresets?: boolean;
}) {
  const { t } = useTranslation();
  const def = customDef ?? EFFECTS.find(e => e.key === effect);
  const { specs, sensors, loaded } = useShaderParams(effect);
  if (!def) return null;
  // A uniform's default is what the current preset ships with, else the shader's own annotation.
  const presetDefaults = cachedAnimateDefaults()?.[effect]?.slots[bundle.selected]?.sensors;
  // The row's reset is live while the slot's stored pick differs from the preset's entry, present against absent included.
  // Without the shipped defaults a built-in has nothing to return to, as with the slot-level reset.
  const defaultsUnknown = !cachedAnimateDefaults() && !isCustomEffectKey(effect);
  const canResetSensor = (su: SensorUniform) => !defaultsUnknown && !sensorBindingsEqual(state.sensors?.[su.name], presetDefaults?.[su.name]);
  const resetSensor = (su: SensorUniform) => {
    const shipped = presetDefaults?.[su.name];
    setSensor(su, shipped ?? null);
  };
  // Applies at once, like every slider. Any pick is stored, even one equal to the shader's default.
  const setSensor = (su: SensorUniform, binding: SensorBinding | null) => {
    const next = { ...state.sensors };
    if (binding) next[su.name] = cleanBinding(binding);
    else delete next[su.name];
    onChange({ sensors: Object.keys(next).length > 0 ? next : undefined }, true);
  };
  const sensorLabel = (su: SensorUniform) => {
    const named = def.sensors?.find(s => s.name === su.name);
    if (named) return named.labelKey ? t(named.labelKey) : named.label;
    return t('lighting.sensor.title');
  };
  const setBackground = (id: string, hex: string, commit: boolean) => {
    const c = hexToHsv(hex);
    // An achromatic pick has no hue of its own; keep the stored one so the picker does not snap to red.
    const hue = c.s === 0 || c.v === 0 ? state.params[`u_${id}Hue`] ?? 0 : c.h / 360;
    onChange({ params: { ...state.params, [`u_${id}Hue`]: hue, [`u_${id}Sat`]: c.s / 100, [`u_${id}Val`]: c.v / 100 } }, commit);
  };
  const selected = bundle.selected;
  // Simple fills are a fixed base colour: no colour wheel, no speed, no
  // contrast, and no preset slots - one look plus its sliders. Saturation is
  // the HSV-S post-process multiplier; simple.frag narrows u_saturation's own
  // range with a hint_range override line, so satSpec needs no isSimple branch.
  const isSimple = categoryOf(effect) === 'simple';
  // Effects with color slots write fragColor from their own color params, so
  // the tint post-process (palette ring, saturation, contrast, the global hex)
  // has no effect on them - showing those controls would be a dead UI.
  const ownsColors = !!def.colors?.length;
  const isSimpleWhite = effect === 'simplewhite';
  const speedSpec = specs['u_speed'];
  const satSpec = specs['u_saturation'];
  const contrastSpec = specs['u_contrast'];
  const intensitySpec = specs['u_intensity'];
  // Speed always leads the sliders, so colour-slot effects take it right under
  // their wheel.
  const speedSlider = loaded && !def.hideSpeed && !staticMode && speedSpec && (
    <Slider orientation="stacked" editable trackFill label={t('lighting.controls.speed')}
      value={clampDisplay(state.speed, speedSpec.min * 50, speedSpec.max * 50)}
      min={Math.round(speedSpec.min * 50)} max={Math.round(speedSpec.max * 50)} zeroMarker
      onChange={(v, commit) => onChange({ speed: v }, commit)} onCommit={onCommit} />
  );
  return (
    <div className={styles.effectControls}>
      {!isSimple && !noPresets && (
        <EffectTemplateSelector
          className={styles.drawerTemplates}
          effect={effect}
          slots={bundle.slots}
          activeIndex={selected}
          onSelect={onTemplateSelect}
          ariaLabel="Presets"
          rgbActiveSlot={rgbActiveSlot}
          panelSlots={panelSlots}
        />
      )}
      <div className={styles.drawerSliders}>
        {ownsColors && (
          <StaticColorSlots slots={def.colors!} state={state} specs={specs} onChange={onChange} onCommit={onCommit}>
            {speedSlider}
          </StaticColorSlots>
        )}
        {!isSimple && !ownsColors && (
          <div className={styles.paletteRingWrap}>
            <PaletteRing
              hue={state.hue}
              colorize={state.colorize}
              onChange={(hue, colorize, commit) => onChange({ hue, colorize }, commit)}
              onCommit={onCommit}
              saturation={state.saturation}
              contrast={state.contrast}
            />
          </div>
        )}
        {!isSimple && !ownsColors && loaded && def.params.filter(p => p.toggle && p.underWheel && specs[p.name]).map(p => (
          <ParamToggle
            key={p.name}
            label={p.labelKey ? t(p.labelKey) : p.label}
            value={state.params[p.name] ?? specs[p.name].defaultValue}
            onChange={v => onChange({ params: { ...state.params, [p.name]: v } }, true)}
          />
        ))}
        {!ownsColors && speedSlider}
        {loaded && !isSimpleWhite && !ownsColors && satSpec && (
          <Slider orientation="stacked" editable trackFill label={t('lighting.controls.saturation')}
            value={clampDisplay(Math.round(state.saturation * 100), Math.round(satSpec.min * 100), Math.round(satSpec.max * 100))}
            min={Math.round(satSpec.min * 100)} max={Math.round(satSpec.max * 100)}
            onChange={(v, commit) => onChange({ saturation: v / 100 }, commit)} onCommit={onCommit} />
        )}
        {loaded && !isSimple && (!ownsColors || def.keepsContrast) && contrastSpec && (
          <Slider orientation="stacked" editable trackFill label={t('lighting.controls.contrast')}
            value={clampDisplay(Math.round(state.contrast * 100), Math.round(contrastSpec.min * 100), Math.round(contrastSpec.max * 100))}
            min={Math.round(contrastSpec.min * 100)} max={Math.round(contrastSpec.max * 100)}
            onChange={(v, commit) => onChange({ contrast: v / 100 }, commit)} onCommit={onCommit} />
        )}
        {loaded && def.showIntensity && intensitySpec && (
          <Slider orientation="stacked" editable trackFill label={t('lighting.controls.intensity')}
            value={clampDisplay(Math.round(state.intensity * 100), Math.round(intensitySpec.min * 100), Math.round(intensitySpec.max * 100))}
            min={Math.round(intensitySpec.min * 100)} max={Math.round(intensitySpec.max * 100)}
            onChange={(v, commit) => onChange({ intensity: v / 100 }, commit)} onCommit={onCommit} />
        )}
        {loaded && def.params.map(p => {
          const spec = specs[p.name];
          if (!spec) return null;
          const label = p.labelKey ? t(p.labelKey) : p.label;
          if (p.toggle) {
            if (p.underWheel && !isSimple && !ownsColors) return null;
            return (
              <ParamToggle
                key={p.name} label={label} value={state.params[p.name] ?? spec.defaultValue}
                onChange={v => onChange({ params: { ...state.params, [p.name]: v } }, true)}
              />
            );
          }
          if (p.options) {
            const currentVal = Math.round(clampToSpec(state.params[p.name] ?? spec.defaultValue, spec));
            return (
              <div key={p.name} className={styles.paramEnumRow}>
                <span className={styles.paramEnumLabel}>{label}</span>
                <Select
                  ariaLabel={label}
                  options={p.options.map(o => ({ value: String(o.value), label: t(o.labelKey) }))}
                  value={String(currentVal)}
                  onChange={v => onChange({ params: { ...state.params, [p.name]: Number(v) } }, true)}
                />
              </div>
            );
          }
          const scale = spec.step < 1 ? Math.round(1 / spec.step) : 1;
          const rawValue = clampToSpec(state.params[p.name] ?? spec.defaultValue, spec);
          const displayValue = Math.round(rawValue * scale);
          const min = Math.round(spec.min * scale);
          const max = Math.round(spec.max * scale);
          const seconds = p.unit === 'seconds' ? secondsDisplay(scale, n => t('lighting.controls.seconds', { n })) : undefined;
          return (
            <Slider orientation="stacked" editable trackFill key={p.name} label={label} value={displayValue} min={min} max={max} zeroMarker={p.zeroMarker}
              formatValue={seconds?.formatValue} entryMap={seconds?.entryMap}
              onChange={(v, commit) => onChange({ params: { ...state.params, [p.name]: v / scale } }, commit)}
              onCommit={onCommit} />
          );
        })}
        {loaded && def.background && specs[`u_${def.background.id}Hue`] && (
          <ParamColor
            label={t(def.background.labelKey)}
            value={slotHex(def.background, state.params, specs)}
            onPreview={hex => setBackground(def.background!.id, hex, false)}
            onCommit={hex => { setBackground(def.background!.id, hex, true); onCommit(); }}
          />
        )}
        {loaded && sensors.map(su => {
          const label = sensorLabel(su);
          return (
            <div key={su.name} className={styles.paramEnumRow}>
              <span className={styles.paramEnumLabel}>{label}</span>
              <SensorBindingEditor
                binding={effectiveBinding(su, state.sensors)}
                ariaLabel={label}
                onChange={binding => setSensor(su, binding)}
                showReset
                onReset={canResetSensor(su) ? () => resetSensor(su) : undefined}
              />
            </div>
          );
        })}
      </div>
      <div className={styles.drawerFooter}>
        <HoverTooltip
          body={noPresets
            ? t(canReset ? 'lighting.controls.reset' : 'lighting.controls.resetAlready')
            : canReset
              ? `${t('lighting.controls.reset')} preset ${selected + 1}`
              : `Preset ${selected + 1} is unchanged`}
          side="top"
        >
          <button
            type="button"
            className={styles.drawerReset}
            onClick={onReset}
            disabled={!canReset}
            aria-label={noPresets ? t('lighting.controls.reset') : `${t('lighting.controls.reset')} preset ${selected + 1}`}
          >{t('lighting.controls.reset')}</button>
        </HoverTooltip>
      </div>
    </div>
  );
});
