import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { Ban, CheckCheck, Lightbulb, PanelsTopLeft, RotateCw, SquareDashed } from 'lucide-react';
import { OnboardingHeader } from '../OnboardingHeader/OnboardingHeader';
import { OnboardingFooter } from '../OnboardingFooter/OnboardingFooter';
import { useTranslation } from '../../../lib/i18n';
import { Overlay } from '../Overlay/Overlay';
import { Button } from '../Button/Button';
import { EmptyState } from '../EmptyState/EmptyState';
import { completeLightingOnboarding } from '../../../api/onboarding';
import {
  fetchLightingDevices,
  fetchLightingStatus,
  setLightingDeviceControlled,
  fetchAnimateDefaults,
  fetchAnimateSettings,
  saveAnimateTemplates,
  startAnimate,
  setAnimateSimple,
  startStatic,
  type LightingDevice,
} from '../../../api/lighting';
import { DEFAULT_STATIC_EFFECT } from '../../../types/lighting';
import { paletteColor, paletteKey } from '../../../types/lightingPalette';
import { SIMPLE_ANIMATION_KEYS, SIMPLE_SLOT, simpleAnimationState } from '../../../panel/widgets/lighting/simpleAnimations';
import { mergeTemplates } from '../../../types/lightingTemplates';
import { ZoneCard, zoneCardUnavailable } from '../../../panel/widgets/lighting/page/ZoneCard';
import { visibleCards } from '../../../panel/widgets/lighting/page/zoneUtils';
import { appendNewCards } from '../../../lib/lightingVisibility';
import { useFeatureFlags, useUiSettingsUpdateSafe } from '../../../hooks/useUiSettings';
import { useZoneSizeDeviceIds } from '../../../hooks/useZoneSizeDeviceIds';
import { OnboardingNote } from '../OnboardingNote/OnboardingNote';
import styles from './LightingOnboardingScreen.module.scss';
import { HoverTooltip } from '../HoverTooltip/HoverTooltip';

export interface LightingOnboardingScreenProps {
  /** Skips every remaining onboarding step; renders the top-right escape hatch when provided. */
  onSkipOnboarding?: () => void;
  open: boolean;
  onComplete: () => void;
  /** Steps back to the previous onboarding screen; the Back button only renders when provided. */
  onBack?: () => void;
}

// RGB detection staggers devices in over several seconds after boot, and a
// rescan completion has no push topic, so the list refreshes on a poll while
// the screen is open.
const POLL_MS = 2000;

// Upper bound on the pending-write poll pause; see pendingWritesRef.
const WRITE_PAUSE_CAP_MS = 10_000;

const noop = () => {};

const MODE_ICON_SIZE = 22;

/** In the order they are offered: drive it all, or choose. */
const MODE_CHOICES = [
  { key: 'simple' as const, Icon: SquareDashed },
  { key: 'advanced' as const, Icon: PanelsTopLeft },
];

// Simple mode's first tile, which a fresh install already runs.
const RAINBOW = SIMPLE_ANIMATION_KEYS[0];
const RAINBOW_SWATCH = 'conic-gradient(#ff2d2d, #ffd21e, #2fd45a, #22d3ee, #2f6bff, #a855f7, #ff2d2d)';

const RGB_WAIT_MS = 30_000;

// Simple mode's own palette colours, so a pick here is the swatch the simple
// page marks active afterwards.
const TEST_COLORS: { id: string; labelKey: string }[] = [
  { id: 'white-1', labelKey: 'lighting.controls.simplewhite' },
  { id: 'red-3', labelKey: 'lighting.controls.simplered' },
  { id: 'orange-3', labelKey: 'lighting.controls.simpleorange' },
  { id: 'green-3', labelKey: 'lighting.controls.simplegreen' },
  { id: 'cyan-3', labelKey: 'lighting.controls.simplecyan' },
  { id: 'blue-3', labelKey: 'lighting.controls.simpleblue' },
  { id: 'violet-3', labelKey: 'lighting.controls.simpleviolet' },
];

// Cards ZoneCard renders non-interactive are excluded from bulk toggles.
const isToggleable = (d: LightingDevice): boolean => !zoneCardUnavailable(d);

/**
 * Last onboarding gate, after the conflict step: every detected RGB device
 * as a whole-card controlled/ignored toggle, all controlled by default.
 * Non-dismissable like WelcomeScreen; Finish is the only way through, and it
 * only dismisses once the completion flag write succeeds. Device toggles
 * write through immediately (same call the lighting page uses), so Finish has
 * nothing to batch.
 */
export function LightingOnboardingScreen({ open, onComplete, onBack, onSkipOnboarding }: LightingOnboardingScreenProps) {
  const { t } = useTranslation();
  const [devices, setDevices] = useState<LightingDevice[] | null>(null);
  const [scanning, setScanning] = useState(false);
  const [rgbUp, setRgbUp] = useState(false);
  // Bounds the wait for OpenRGB so a box that never starts it still settles.
  const [rgbWaitOver, setRgbWaitOver] = useState(false);
  const lightingOn = useFeatureFlags().lighting;
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(false);
  // RAINBOW or a palette id: what the lights are wearing, and what Finish keeps.
  const [pick, setPick] = useState<string>(RAINBOW);
  // Which way the app opens after this, and whether this screen picks devices
  // at all. Simple drives everything, so there is nothing here to choose.
  const [mode, setMode] = useState<'simple' | 'advanced'>('simple');
  const updateUiSettings = useUiSettingsUpdateSafe();
  const zoneSizeDeviceIds = useZoneSizeDeviceIds(open, devices);
  const awaitingRgbRef = useRef(false);
  const devicesRef = useRef<LightingDevice[] | null>(null);
  devicesRef.current = devices;
  // What the user asked for per device, held until the service reports it.
  // A poll that started before the write lands still answers with the old
  // value, and applying it puts the card back the way it was.
  const intentRef = useRef(new Map<string, boolean>());
  // Simple drives everything but a keyboard held off for its volume dial;
  // only advanced shows each device as the user left it.
  const displayDevice = (d: LightingDevice): LightingDevice => (
    mode === 'simple' && !d.lightingStopsVolumeDial ? { ...d, controlled: true } : d
  );

  // A colour renders in each card's own LED strip, the way a Static pick does;
  // the rainbow is an animation and has no single colour to paint there.
  const pickColor = pick === RAINBOW ? undefined : paletteColor(pick);
  const testPick = pickColor
    ? { key: paletteKey(pickColor.id), hex: pickColor.hex, slot: 0, version: pickColor.id }
    : undefined;
  // Timestamp of the last local toggle (bumped again when its write settles);
  // a poll response whose fetch started before it would clobber the
  // optimistic flip with pre-write server state.
  const mutatedAtRef = useRef(0);
  // Outstanding controlled-write count. A poll dispatched after a click but
  // served before the POST commits still carries pre-write state - the
  // timestamp guard alone cannot see that window, so device-list application
  // also pauses while any write is in flight. The pause is capped from the
  // last write start: postService has no timeout, and a never-settling write
  // must degrade back to eventual consistency, not freeze the list.
  const pendingWritesRef = useRef(0);
  const lastWriteStartAtRef = useRef(0);
  // Serializes polls: a tick during an in-flight fetch is skipped, so a slow
  // response can never land after (and overwrite) a newer one.
  const pollInFlightRef = useRef(false);

  const refresh = useCallback(async () => {
    if (pollInFlightRef.current) return;
    pollInFlightRef.current = true;
    try {
      const startedAt = Date.now();
      const [data, status] = await Promise.all([
        fetchLightingDevices().catch(() => null),
        fetchLightingStatus().catch(() => null),
      ]);
      const writesPending = pendingWritesRef.current > 0
        && Date.now() - lastWriteStartAtRef.current < WRITE_PAUSE_CAP_MS;
      if (data && mutatedAtRef.current < startedAt && !writesPending) {
        const intents = intentRef.current;
        const fresh = (data.devices ?? []).map(d => {
          const want = intents.get(d.id);
          if (want === undefined) return d;
          if ((d.controlled !== false) === want) { intents.delete(d.id); return d; }
          return { ...d, controlled: want };
        });
        // While OpenRGB is still starting, listed cards keep their order and only new ones are appended.
        // The poll that sees it running replaces the list outright.
        const holdOrder = awaitingRgbRef.current && status?.rgbRunning !== true;
        setDevices(prev => (holdOrder && prev && prev.length > 0 ? appendNewCards(prev, fresh) : fresh));
      }
      // isInit=false with the RGB subprocess up means the bridge is still
      // coming online: treat it as scanning so a fresh boot shows progress,
      // not "no devices". With the subprocess down (lighting off entirely)
      // no devices can ever arrive, so that is the real empty state.
      setRgbUp(status?.rgbRunning === true);
      setScanning(status?.scanning === true || (data?.isInit === false && status?.rgbRunning === true));
    } finally {
      pollInFlightRef.current = false;
    }
  }, []);

  // Polls only until a scan has settled with devices in hand. Left running it
  // keeps rebuilding the list underneath the user, which reorders the cards
  // and makes a click land on a card object that no longer exists.
  const awaitingRgb = lightingOn && !rgbUp && !rgbWaitOver;
  awaitingRgbRef.current = awaitingRgb;
  const settled = devices !== null && devices.length > 0 && !scanning && !awaitingRgb;
  useEffect(() => {
    if (!open || !awaitingRgb) return;
    const timer = setTimeout(() => setRgbWaitOver(true), RGB_WAIT_MS);
    return () => clearTimeout(timer);
  }, [open, awaitingRgb]);
  useEffect(() => {
    if (!open || settled) return;
    void refresh();
    const timer = setInterval(() => { void refresh(); }, POLL_MS);
    return () => clearInterval(timer);
  }, [open, settled, refresh]);

  // Picks are saved, not previewed: Finish keeps whatever the lights show.
  // They run one at a time and only the latest runs at all, so a slow earlier
  // pick can never land on top of the one the dots show.
  const pickSeqRef = useRef(0);
  const pickChainRef = useRef<Promise<void>>(Promise.resolve());
  const applyPick = useCallback((id: string, apply: () => Promise<unknown>) => {
    setPick(id);
    const seq = ++pickSeqRef.current;
    pickChainRef.current = pickChainRef.current.then(async () => {
      if (seq !== pickSeqRef.current) return;
      try { await apply(); } catch { /* best-effort */ }
    });
  }, []);

  const runRainbow = useCallback(() => {
    applyPick(RAINBOW, async () => {
      // The effect's first preset: stock defaults merged with any saved edit,
      // selected (awaited, before the start) when it was elsewhere.
      const [saved, defaults] = await Promise.all([fetchAnimateSettings(), fetchAnimateDefaults()]);
      if (!saved || !defaults) return;
      const bundle = mergeTemplates(RAINBOW, saved.templates?.[RAINBOW], defaults);
      if (bundle.selected !== SIMPLE_SLOT) {
        await saveAnimateTemplates({ ...(saved.templates ?? {}), [RAINBOW]: { ...bundle, selected: SIMPLE_SLOT } }).catch(() => {});
      }
      const slot0 = bundle.slots[SIMPLE_SLOT];
      const state = simpleAnimationState(slot0, false);
      await startAnimate(RAINBOW, state.speed, state.intensity, state.hue, state.colorize, state.saturation, state.contrast, state.params, true, state.sensors, mode === 'simple');
    });
  }, [applyPick, mode]);

  // The simple page's palette path: Static owns the output first, then every
  // device is pinned to the color.
  const runColor = useCallback((id: string) => {
    const color = paletteColor(id);
    if (!color) return;
    applyPick(id, async () => {
      // The exact global flat color: every device that follows the global mode wears it.
      await startStatic(DEFAULT_STATIC_EFFECT, 1, 0, 0, 1, 1, {}, true, color.hex);
    });
  }, [applyPick]);

  if (!open) return null;

  const cards = devices === null ? null : visibleCards(devices);
  const toggleables = (cards ?? []).filter(isToggleable);
  // A keyboard held off for its volume dial is turned on from its own card, not by Select all.
  const targetsOf = (controlled: boolean) =>
    toggleables.filter(d => (d.controlled !== false) !== controlled && !(controlled && d.lightingStopsVolumeDial));

  const handleToggle = (card: LightingDevice) => {
    mutatedAtRef.current = Date.now();
    pendingWritesRef.current += 1;
    lastWriteStartAtRef.current = Date.now();
    // The live value, not the captured card: a rescan can replace the device
    // objects between render and click, and a stale one would invert the write.
    const live = devicesRef.current?.find(d => d.id === card.id) ?? card;
    const nextControlled = live.controlled === false;
    intentRef.current.set(card.id, nextControlled);
    setDevices(prev => prev?.map(d => (d.id === card.id ? { ...d, controlled: nextControlled } : d)) ?? prev);
    setLightingDeviceControlled(card.id, nextControlled, ...(nextControlled && live.lightingStopsVolumeDial ? [true] : []))
      .catch(() => { /* poll reconciles */ })
      .finally(() => {
        pendingWritesRef.current -= 1;
        mutatedAtRef.current = Date.now();
      });
  };

  const handleSetAll = (controlled: boolean) => {
    const targets = targetsOf(controlled);
    if (targets.length === 0) return;
    const ids = new Set(targets.map(d => d.id));
    for (const id of ids) intentRef.current.set(id, controlled);
    mutatedAtRef.current = Date.now();
    pendingWritesRef.current += targets.length;
    lastWriteStartAtRef.current = Date.now();
    void Promise.allSettled(targets.map(d => setLightingDeviceControlled(d.id, controlled)))
      .then(() => {
        pendingWritesRef.current -= targets.length;
        mutatedAtRef.current = Date.now();
      });
    setDevices(prev => prev?.map(d => (ids.has(d.id) ? { ...d, controlled } : d)) ?? prev);
  };

  const handleContinue = async () => {
    if (submitting) return;
    setSubmitting(true);
    setError(false);
    try {
      // A device detected after the color was picked follows the global color.
      await pickChainRef.current;
      // The pick may predate the mode choice; the running sweep has to follow the chosen one.
      if (pick === RAINBOW) await setAnimateSimple(mode === 'simple').catch(() => {});
      updateUiSettings({ lightingDashboardMode: mode });
      const result = await completeLightingOnboarding();
      if (result?.lightingCompleted) {
        onComplete();
      } else {
        setError(true);
      }
    } catch {
      setError(true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Overlay
      open={open}
      onClose={noop}
      noEscDismiss
      noBackdropDismiss
      onEnter={handleContinue}
      autoFocus="container"
      ariaLabel={t('lightingOnboarding.title')}
      className={styles.surface}
      backdropClassName={styles.backdrop}
    >
      <OnboardingHeader onBack={onBack} onSkip={onSkipOnboarding} backDisabled={submitting} />
      <div className={styles.hero}>
        <span className={styles.heroIcon} aria-hidden>
          <Lightbulb size={40} />
        </span>
        <h1 className={styles.title}>{t('lightingOnboarding.title')}</h1>
      </div>

      <div className={styles.modeRow} role="radiogroup" aria-label={t('lightingOnboarding.modeLabel')}>
        {MODE_CHOICES.map(({ key, Icon }) => (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={mode === key}
            className={`${styles.modeCard} ${mode === key ? styles.modeCardActive : ''}`}
            onClick={() => setMode(key)}
          >
            <span className={styles.modeIcon} aria-hidden><Icon size={MODE_ICON_SIZE} /></span>
            <span className={styles.modeText}>
              <span className={styles.modeName}>{t(`lightingOnboarding.mode.${key}`)}</span>
              <span className={styles.modeHint}>{t(`lightingOnboarding.mode.${key}.hint`)}</span>
            </span>
          </button>
        ))}
      </div>


      {cards !== null && cards.length > 0 && (
        <div className={styles.bulkRow}>
          <Button
            tone="ghost"
            size="sm"
            icon={<CheckCheck />}
            disabled={mode !== 'advanced' || targetsOf(true).length === 0}
            onClick={() => handleSetAll(true)}
          >
            {t('lighting.ledMap.selectAll')}
          </Button>
          <Button
            tone="ghost"
            size="sm"
            icon={<Ban />}
            disabled={mode !== 'advanced' || toggleables.every(d => d.controlled === false)}
            onClick={() => handleSetAll(false)}
          >
            {t('lightingOnboarding.selectNone')}
          </Button>
        </div>
      )}

      <div className={styles.deviceArea}>
        {cards !== null && cards.length > 0 && (
          <>
            <div
              className={`${styles.deviceGrid} ${mode === 'advanced' ? '' : styles.deviceGridLocked}`}
              role="group"
              aria-label={t('lightingOnboarding.title')}
            >
              {cards.map(raw => (
                <ZoneCard
                  key={raw.id}
                  device={displayDevice(raw)}
                  notice={raw.lightingStopsVolumeDial ? t('lighting.devices.volumeDialOff') : undefined}
                  ledPick={testPick}
                  toggleMode
                  selected={false}
                  indent={false}
                  onSelect={noop}
                  onTogglePower={noop}
                  onToggleControlled={mode === 'advanced' ? () => handleToggle(raw) : undefined}
                  onOpenSettings={noop}
                  needsLedCounts={zoneSizeDeviceIds.has(raw.id)}
                />
              ))}
            </div>
          </>
        )}
        {cards !== null && cards.length === 0 && (scanning ? (
          <EmptyState
            icon={<RotateCw className={styles.scanningIcon} />}
            title={t('lightingOnboarding.scanning')}
          />
        ) : (
          <EmptyState
            icon={<Lightbulb />}
            title={t('lighting.devices.empty')}
            hint={t('lightingOnboarding.emptyHint')}
          />
        ))}
      </div>

      {/* Below the listing and outside its scroller: the strip and the scanning
          note must not resize the scrollable area as devices arrive. */}
      {scanning && cards !== null && cards.length > 0 && (
        <p className={styles.scanningNote}>
          <RotateCw className={styles.scanningIcon} aria-hidden />
          {t('lightingOnboarding.scanning')}
        </p>
      )}

      {cards !== null && cards.length > 0 && (
        <div className={styles.testStrip} role="group" aria-label={t('lightingOnboarding.testColors')}>
          <span className={styles.testLabel}>{t('lightingOnboarding.testColors')}</span>
          <HoverTooltip body={t('lighting.controls.rainbow')}>
            <button
              type="button"
              className={`${styles.swatch} ${pick === RAINBOW ? styles.swatchActive : ''}`}
              style={{ '--swatch': RAINBOW_SWATCH } as CSSProperties}
              aria-label={t('lighting.controls.rainbow')}
              aria-pressed={pick === RAINBOW}
              onClick={runRainbow}
            />
          </HoverTooltip>
          {TEST_COLORS.map(c => (
            <HoverTooltip key={c.id} body={t(c.labelKey)}>
              <button
                type="button"
                className={`${styles.swatch} ${pick === c.id ? styles.swatchActive : ''}`}
                style={{ '--swatch': paletteColor(c.id)?.hex } as CSSProperties}
                aria-label={t(c.labelKey)}
                aria-pressed={pick === c.id}
                onClick={() => runColor(c.id)}
              />
            </HoverTooltip>
          ))}
        </div>
      )}

      <OnboardingFooter
        label={t('onboarding.finish')}
        onContinue={handleContinue}
        loading={submitting}
        error={error ? t('welcome.error') : undefined}
      >
        <OnboardingNote>{t('lightingOnboarding.hint')}</OnboardingNote>
      </OnboardingFooter>
    </Overlay>
  );
}
