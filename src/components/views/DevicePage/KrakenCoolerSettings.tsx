import { useCallback, useEffect, useRef, useState } from 'react';
import { Image as ImageIcon, Lightbulb, Sparkles, Unplug } from 'lucide-react';
import { EmptyState } from '../../common/EmptyState/EmptyState';
import { SettingSelect, SettingSlider, SettingToggle } from '../../common/SettingRow/SettingRow';
import { Button } from '../../common/Button/Button';
import { MediaCropper, type NormalizedCrop } from '../../common/MediaCropper/MediaCropper';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import {
  encodeKrakenFrame,
  getKrakenState,
  setKrakenLcd,
  uploadKrakenLcdGif,
  uploadKrakenLcdImage,
  uploadKrakenLcdKlipy,
  type KrakenLcdPatch,
  type KrakenState,
} from '../../../api/nzxt-kraken';
import type { KlipyGif } from '../../../api/klipy';
import { KlipyPicker } from '../../common/KlipyPicker/KlipyPicker';
import { useDeviceScheduleBinding } from '../../../hooks/useDeviceScheduleBinding';
import { useUnitPrefs } from '../../../hooks/useUiSettings';
import { useTranslation } from '../../../lib/i18n';
import { convertTemperature, formatNumber, localizeNumbers, tempUnitSymbol } from '../../../lib/units';
import { KrakenFirmwareLightingSection } from './KrakenFirmwareLighting';
import styles from './LianLiDevicePage.module.scss';
import { useReportDeviceWaiting } from './deviceDetecting';

// Matches the service status poll so the readout tracks the cooler without adding load.
const STATE_POLL_MS = 1000;

const LCD_MODES: { value: KrakenState['lcdMode']; labelKey: string }[] = [
  { value: 'liquid', labelKey: 'devices.nzxt-kraken.screenModeLiquid' },
  { value: 'image', labelKey: 'devices.nzxt-kraken.screenModeImage' },
  { value: 'off', labelKey: 'devices.nzxt-kraken.screenModeOff' },
];

const LCD_ROTATIONS = [0, 90, 180, 270];

/**
 * The Kraken's hardware options: cooling readout, the LCD's own display controls,
 * and the RGB channel summary. Hosted by the LCD panel page's settings tab, and by
 * KrakenDevicePage when no panel session exists to host it.
 */
export function KrakenCoolerSettings({ onSectionNavigate, screenStreamed = false }: {
  onSectionNavigate?: (section: string) => void;
  // True when a panel session owns the LCD. It re-activates its own bucket every frame,
  // so a display mode or a still image picked here is overwritten within a frame period;
  // the controls that lose are hidden rather than left there looking broken.
  screenStreamed?: boolean;
}) {
  const { t } = useTranslation();
  const { numberFormat, monitoringTempUnit } = useUnitPrefs();
  const [connection, setConnection] = useState<'unknown' | 'connected' | 'disconnected'>('unknown');
  useReportDeviceWaiting(connection !== 'connected');
  const [state, setState] = useState<KrakenState | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadError, setUploadError] = useState(false);
  const [klipyOpen, setKlipyOpen] = useState(false);
  const [klipyBusy, setKlipyBusy] = useState<string | null>(null);
  const aliveRef = useRef(true);
  const fileRef = useRef<HTMLInputElement | null>(null);
  // The picked file waiting in the cropper; its object URL is revoked when it closes.
  const [cropState, setCropState] = useState<{ file: File; src: string } | null>(null);
  // Set while the brightness thumb is being dragged, so the poll below keeps the local
  // value instead of snapping it back to whatever the cooler last reported.
  const brightnessDirtyRef = useRef(false);
  // Same guard for the sleep toggle while its write is in flight.
  const sleepDirtyRef = useRef(false);

  const refresh = useCallback(async () => {
    const s = await getKrakenState();
    if (!aliveRef.current || s === null) return;
    if (!s.isConnected) {
      setConnection('disconnected');
      setState(null);
      return;
    }
    setConnection('connected');
    setState(prev => {
      if (!prev) return s;
      let merged = s;
      if (brightnessDirtyRef.current) merged = { ...merged, lcdBrightness: prev.lcdBrightness };
      if (sleepDirtyRef.current) merged = { ...merged, lcdSleepWhenLocked: prev.lcdSleepWhenLocked };
      return merged;
    });
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    void refresh();
    const onFocus = () => { void refresh(); };
    window.addEventListener('focus', onFocus);
    const id = window.setInterval(() => { void refresh(); }, STATE_POLL_MS);
    return () => {
      aliveRef.current = false;
      window.removeEventListener('focus', onFocus);
      window.clearInterval(id);
    };
  }, [refresh]);

  const commitLcd = useCallback(async (patch: KrakenLcdPatch) => {
    setSaving(true);
    try {
      await setKrakenLcd(patch);
      await refresh();
    } finally {
      if (aliveRef.current) setSaving(false);
    }
  }, [refresh]);

  const sendImage = useCallback(async (file: File, crop?: NormalizedCrop) => {
    if (!state) return;
    setSaving(true);
    setUploadError(false);
    try {
      if (state.lcdGif && file.type === 'image/gif') {
        const ok = await uploadKrakenLcdGif(file, crop);
        if (aliveRef.current && !ok) setUploadError(true);
        await refresh();
        return;
      }
      const bitmap = await createImageBitmap(file);
      try {
        const rgba = await encodeKrakenFrame(
          bitmap, state.lcdWidth, state.lcdHeight, bitmap.width, bitmap.height, crop);
        const ok = await uploadKrakenLcdImage(rgba);
        if (aliveRef.current && !ok) setUploadError(true);
      } finally {
        bitmap.close();
      }
      await refresh();
    } catch {
      if (aliveRef.current) setUploadError(true);
    } finally {
      if (aliveRef.current) setSaving(false);
    }
  }, [state, refresh]);

  // The cropper needs the panel's real aspect, which the service reports with the state.
  const screenAspect = state?.lcdWidth && state?.lcdHeight ? state.lcdWidth / state.lcdHeight : null;

  const onPickImage = useCallback((file: File | undefined) => {
    if (!file || !state) return;
    // A GIF goes to the service to crop; a service that does not report support would ignore the crop.
    const gifUnsupported = state.lcdGif && file.type === 'image/gif' && !state.lcdGifCrop;
    if (screenAspect === null || gifUnsupported) {
      void sendImage(file);
      return;
    }
    setCropState({ file, src: URL.createObjectURL(file) });
  }, [state, screenAspect, sendImage]);

  const closeCropper = useCallback(() => {
    setCropState(prev => {
      if (prev) URL.revokeObjectURL(prev.src);
      return null;
    });
  }, []);

  const onCropConfirm = useCallback(async (crop: NormalizedCrop) => {
    if (!cropState) return;
    const { file } = cropState;
    closeCropper();
    await sendImage(file, crop);
  }, [cropState, closeCropper, sendImage]);

  const onPickKlipy = useCallback(async (gif: KlipyGif) => {
    setKlipyBusy(gif.slug);
    setSaving(true);
    setUploadError(false);
    try {
      const ok = await uploadKrakenLcdKlipy(gif.slug);
      if (!aliveRef.current) return;
      if (ok) {
        setKlipyOpen(false);
        await refresh();
      } else {
        setUploadError(true);
      }
    } finally {
      if (aliveRef.current) {
        setKlipyBusy(null);
        setSaving(false);
      }
    }
  }, [refresh]);

  const { binding: scheduleBinding, modal: scheduleModal } = useDeviceScheduleBinding('nzxt-kraken-lcd', true);

  if (connection === 'disconnected') {
    return <EmptyState icon={<Unplug size={40} />} title={t('devices.nzxt-kraken.notConnected')} />;
  }

  const loaded = state !== null;

  return (
    <>
      {scheduleModal}
      <SettingsSection
        title={t('devices.nzxt-kraken.statusSection')}
        boxClassName={styles.sectionBox}
      >
        <div className={`${styles.row} ${!loaded ? styles.rowDisabled : ''}`}>
          <span className={styles.rowLabel}>{t('devices.nzxt-kraken.liquid')}</span>
          <span className={styles.rowValue}>
            {loaded
              ? `${formatNumber(convertTemperature(state.liquidTempC, monitoringTempUnit), numberFormat, { maximumFractionDigits: 1 })}${tempUnitSymbol(monitoringTempUnit)}`
              : ''}
          </span>
          <span className={styles.rowValue} />
        </div>
        <div className={`${styles.row} ${!loaded ? styles.rowDisabled : ''}`}>
          <span className={styles.rowLabel}>{t('devices.nzxt-kraken.pump')}</span>
          <span className={styles.rowValue}>{loaded ? `${formatNumber(state.pumpRpm, numberFormat)} RPM` : ''}</span>
          <span className={styles.rowValue}>{loaded ? localizeNumbers(`${state.pumpDuty}%`, numberFormat) : ''}</span>
        </div>
        <div className={`${styles.row} ${!loaded ? styles.rowDisabled : ''}`}>
          <span className={styles.rowLabel}>{t('devices.nzxt-kraken.fans')}</span>
          <span className={styles.rowValue}>{loaded ? `${formatNumber(state.fanRpm, numberFormat)} RPM` : ''}</span>
          <span className={styles.rowValue}>{loaded ? localizeNumbers(`${state.fanDuty}%`, numberFormat) : ''}</span>
        </div>
      </SettingsSection>

      <SettingsSection
        title={t('devices.nzxt-kraken.screenSection')}
        boxClassName={styles.sectionBox}
      >
        {loaded && !state.hasLcd ? (
          <p className={styles.customNote} data-settings-aside="true">
            {t('devices.nzxt-kraken.screenUnavailable')}
          </p>
        ) : (
          <>
            {screenStreamed ? (
              <p className={styles.customNote} data-settings-aside="true">
                {t('devices.nzxt-kraken.screenOwnedByPanel')}
              </p>
            ) : (
            <SettingSelect
              label={t('devices.nzxt-kraken.screenMode')}
              value={state?.lcdMode ?? 'liquid'}
              onChange={v => { void commitLcd({ mode: v as KrakenState['lcdMode'] }); }}
              options={LCD_MODES.map(m => ({ value: m.value, label: t(m.labelKey) }))}
              disabled={!loaded}
            />
            )}

            <SettingSlider
              editable
              trackFill
              label={t('devices.nzxt-kraken.screenBrightness')}
              schedule={scheduleBinding ?? undefined}
              value={state?.lcdBrightness ?? 0}
              min={0}
              max={100}
              step={1}
              formatValue={v => localizeNumbers(`${v}%`, numberFormat)}
              ariaLabel={t('devices.nzxt-kraken.screenBrightnessAria')}
              disabled={!loaded}
              onChange={(v: number, commit?: boolean) => {
                if (!state) return;
                brightnessDirtyRef.current = true;
                setState({ ...state, lcdBrightness: v });
                if (commit) void commitLcd({ brightness: v }).finally(() => { brightnessDirtyRef.current = false; });
              }}
              onCommit={(v: number) => {
                void commitLcd({ brightness: v }).finally(() => { brightnessDirtyRef.current = false; });
              }}
            />

            <SettingSelect
              label={t('devices.nzxt-kraken.screenRotation')}
              value={String(state?.lcdOrientation ?? 0)}
              onChange={v => { void commitLcd({ orientation: Number(v) }); }}
              options={LCD_ROTATIONS.map(deg => ({
                value: String(deg),
                label: localizeNumbers(`${deg}°`, numberFormat),
              }))}
              disabled={!loaded}
            />

            <SettingToggle
              label={t('devices.lcd.sleepWhenLocked')}
              checked={state?.lcdSleepWhenLocked ?? true}
              onChange={() => {
                if (!state) return;
                const next = !(state.lcdSleepWhenLocked ?? true);
                setState({ ...state, lcdSleepWhenLocked: next });
                sleepDirtyRef.current = true;
                void commitLcd({ sleepWhenLocked: next }).finally(() => {
                  sleepDirtyRef.current = false;
                  void refresh();
                });
              }}
              disabled={!loaded}
            />

            {!screenStreamed && (
              <>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              hidden
              onChange={e => {
                onPickImage(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <Button
              className={styles.lightingLink}
              size="sm"
              tone="neutral"
              icon={<ImageIcon size={14} />}
              disabled={!loaded || saving}
              onClick={() => fileRef.current?.click()}
            >
              {t('devices.nzxt-kraken.screenPickImage')}
            </Button>
            {state?.lcdGif && (
              <>
                <Button
                  className={styles.lightingLink}
                  size="sm"
                  tone="neutral"
                  icon={<Sparkles size={14} aria-hidden />}
                  disabled={saving}
                  onClick={() => setKlipyOpen(true)}
                >
                  {t('lighting.controls.klipyBrowse')}
                </Button>
                <KlipyPicker
                  open={klipyOpen}
                  busySlug={klipyBusy}
                  importError={klipyOpen && uploadError ? t('devices.nzxt-kraken.screenUploadFailed') : null}
                  onPick={onPickKlipy}
                  onClose={() => { setKlipyOpen(false); setUploadError(false); }}
                />
              </>
            )}
            {uploadError && (
              <p className={styles.customNote} data-settings-aside="true">
                {t('devices.nzxt-kraken.screenUploadFailed')}
              </p>
            )}
            {cropState && screenAspect !== null && (
              <MediaCropper
                src={cropState.src}
                aspect={screenAspect}
                round
                onConfirm={crop => { void onCropConfirm(crop); }}
                onCancel={closeCropper}
              />
            )}
              </>
            )}
          </>
        )}
      </SettingsSection>

      <SettingsSection
        title={t('devices.nzxt-kraken.lightingSection')}
        boxClassName={styles.sectionBox}
      >
        {(state?.channels ?? []).map(ch => (
          <div key={ch.id} className={styles.row}>
            <span className={styles.rowLabel}>{ch.accessoryName}</span>
            <span className={styles.rowValue}>
              {t('devices.nzxt-kraken.ledCount', { n: ch.ledCount })}
            </span>
            <span className={styles.rowValue} />
          </div>
        ))}
        <p className={styles.customNote} data-settings-aside="true">
          {t('devices.nzxt-kraken.lightingNote')}
        </p>
        {onSectionNavigate && (
          <Button
            className={styles.lightingLink}
            size="sm"
            tone="neutral"
            icon={<Lightbulb size={14} />}
            onClick={() => onSectionNavigate('lighting')}
          >
            {t('smartLights.colorOnLightingPage')}
          </Button>
        )}
      </SettingsSection>

      <KrakenFirmwareLightingSection />
    </>
  );
}
