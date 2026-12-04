import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchGlobalBrightness, setGlobalBrightness } from '../../../../api/lighting';
import { useScheduleSliderProps, type BrightnessScheduleBinding } from '../../../../components/common/BrightnessScheduleButton/BrightnessScheduleButton';
import { Slider } from '../../../../components/common/Slider/Slider';
import { VerticalSlider } from '../../../../components/common/Slider/VerticalSlider';
import { useLightingScheduleBinding } from '../../../../hooks/useLightingScheduleBinding';
import { useThrottle } from '../../../../hooks/cadence';
import { useTopicCallback } from '../../../../hooks/useMultiplexSocket';
import { useTranslation } from '../../../../lib/i18n';
import styles from '../LightingPage.module.scss';

/**
 * Master brightness slider at the top of the lighting page. Joins each
 * per-device brightness before colour reaches hardware: by default effective LED
 * brightness is `min(global, device / 100)`, so a device never renders
 * brighter than master; with the brightness multiplier on it is
 * `global * device / 100`. Stored 0..1 on the service side, surfaced
 * 0..100% in the UI.
 *
 * While the time-of-day schedule is on, its current level is a second cap on
 * top of the slider, shown the way the per-device slider shows this one: a
 * marker at the scheduled level and the fill past it dimmed when it is the
 * lower of the two. A sun button beside the label opens the brightness settings in
 * place, whether the schedule is on or off.
 *
 * Three layouts share this data path (`variant`): `stacked` is a labelled row
 * that reads as the first control in the effect dock's stack; `vertical` is the
 * sun, an editable value and a vertical track filling the collapsed dock strip;
 * `inline` is the sun and a compact slider in Simple mode's tab row. The
 * vertical and inline layouts carry no visible label, only the accessible name.
 */
export function GlobalBrightnessSlider({ serviceOnline, onValue, onEditStart, onEditEnd, syncTo, variant = 'stacked' }: {
  serviceOnline: boolean;
  /** Stacked is the dock row; vertical fills the collapsed dock strip; inline is the sun, a compact slider and the value in one row. */
  variant?: 'stacked' | 'vertical' | 'inline';
  /** Every value the slider learns of, from the service or from an edit. */
  onValue?: (percent: number) => void;
  /** Before an edit changes the value, so a history can record the one it replaces. Repeats within one drag. */
  onEditStart?: () => void;
  /** The edit was committed. */
  onEditEnd?: () => void;
  /** A value set from outside (an undo): shown at once, ahead of the post-edit refetch hold. A new `nonce` applies it. */
  syncTo?: { percent: number; nonce: number };
}) {
  const { binding, modal } = useLightingScheduleBinding(serviceOnline);
  // Read through refs so an inline callback from the parent does not retrigger the fetch effect.
  const hooksRef = useRef({ onValue, onEditStart, onEditEnd });
  hooksRef.current = { onValue, onEditStart, onEditEnd };
  // Null until the first fetch resolves, to avoid flashing 100% on
  // mount when the persisted value is anything else.
  const [percent, setPercent] = useState<number | null>(null);
  const throttle = useThrottle();
  // Active-drag window. Mid-drag topic pushes (including the broadcast
  // from our own throttled POST) would refetch the persisted value and
  // snap the thumb back to the last-committed server value.
  const localEditUntilRef = useRef(0);

  const refresh = useCallback(() => {
    if (Date.now() < localEditUntilRef.current) return;
    fetchGlobalBrightness().then(data => {
      if (!data) return;
      const next = Math.round(Math.max(0, Math.min(1, data.value)) * 100);
      setPercent(next);
      hooksRef.current.onValue?.(next);
    }).catch(() => { /* best-effort */ });
  }, []);

  useEffect(() => {
    if (!serviceOnline) return;
    refresh();
  }, [serviceOnline, refresh]);

  const syncNonce = syncTo?.nonce;
  const syncPercent = syncTo?.percent;
  useEffect(() => {
    if (syncNonce === undefined || syncPercent === undefined) return;
    localEditUntilRef.current = 0;
    setPercent(syncPercent);
  }, [syncNonce, syncPercent]);

  // Stay in sync if another client (or a profile load) mutates the global
  // brightness. Every /lighting/* mutation publishes a `lighting` frame.
  useTopicCallback('lighting', serviceOnline, refresh);

  const sendValue = useCallback((next: number) => {
    setGlobalBrightness(Math.max(0, Math.min(1, next / 100))).catch(() => { /* best-effort */ });
  }, []);

  // True from the first change of a drag until its commit; a commit with none is a typed edit.
  const draggingRef = useRef(false);
  const handleChange = useCallback((value: number) => {
    draggingRef.current = true;
    hooksRef.current.onEditStart?.();
    localEditUntilRef.current = Date.now() + 1500;
    setPercent(value);
    hooksRef.current.onValue?.(value);
    throttle(() => sendValue(value));
  }, [sendValue, throttle]);

  const handleCommit = useCallback((value: number) => {
    if (!draggingRef.current) hooksRef.current.onEditStart?.();
    draggingRef.current = false;
    localEditUntilRef.current = Date.now() + 1500;
    hooksRef.current.onValue?.(value);
    sendValue(value);
    hooksRef.current.onEditEnd?.();
  }, [sendValue]);

  return (
    <>
      <GlobalBrightnessSliderView variant={variant} percent={percent} binding={binding} onChange={handleChange} onCommit={handleCommit} />
      {modal}
    </>
  );
}

interface GlobalBrightnessSliderViewProps {
  variant: 'stacked' | 'vertical' | 'inline';
  /** Null until the persisted value is known. */
  percent: number | null;
  /** Null until the schedule has loaded: the sun then stays out. */
  binding: BrightnessScheduleBinding | null;
  onChange: (value: number) => void;
  onCommit: (value: number) => void;
}

/**
 * The master brightness row: stacked slider plus the shared sun button, whose
 * popover holds the lighting follow switch. The schedule only caps the slider
 * while it is on and lighting follows it.
 */
function GlobalBrightnessSliderView({
  variant, percent, binding, onChange, onCommit,
}: GlobalBrightnessSliderViewProps) {
  const { t } = useTranslation();
  const sched = useScheduleSliderProps(binding ?? undefined, percent ?? 0);
  if (variant !== 'stacked') {
    // The vertical track and the tab-row slider reserve nothing: the hydrating value is simply absent.
    if (percent === null) return null;
    const label = t('lighting.settings.brightnessLabel');
    const vertical = variant === 'vertical';
    return (
      <div className={vertical ? styles.brightnessStrip : styles.brightnessInline}>
        {sched.sun}
        {vertical ? (
          <VerticalSlider
            ariaLabel={label}
            valueLabel={t('lighting.settings.brightnessValue')}
            valueText={`${percent}%`}
            value={percent}
            min={0}
            max={100}
            step={1}
            fillCap={sched.fillCap}
            marker={sched.marker}
            markerTooltip={sched.markerTooltip}
            onChange={onChange}
            onCommit={onCommit}
          />
        ) : (
          <div className={styles.brightnessInlineSlider}>
            <Slider
              // eslint-disable-next-line i18next/no-literal-string -- slider layout enum
              orientation="inline"
              editable
              trackFill
              ariaLabel={label}
              value={percent}
              min={0}
              max={100}
              step={1}
              fillCap={sched.fillCap}
              marker={sched.marker}
              markerTooltip={sched.markerTooltip}
              onChange={onChange}
              onCommit={onCommit}
            />
          </div>
        )}
      </div>
    );
  }
  if (percent === null) {
    // Reserve the row so the OpenRGB badge doesn't shift when the
    // slider hydrates.
    return <div className={styles.globalBrightnessSlider} aria-hidden />;
  }

  return (
    <div className={styles.globalBrightnessSlider}>
      <Slider
        // eslint-disable-next-line i18next/no-literal-string -- slider layout enum
        orientation="stacked"
        editable
        trackFill
        label={t('lighting.settings.brightnessLabel')}
        ariaLabel={t('lighting.settings.brightnessLabel')}
        value={percent}
        min={0}
        max={100}
        step={1}
        fillCap={sched.fillCap}
        marker={sched.marker}
        markerTooltip={sched.markerTooltip}
        labelAction={sched.sun}
        onChange={onChange}
        onCommit={onCommit}
      />
    </div>
  );
}
