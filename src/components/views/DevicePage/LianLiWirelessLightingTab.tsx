import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { SettingRow, SettingSelect, SettingToggle } from '../../common/SettingRow/SettingRow';
import { HsvPicker } from '../../common/HsvPicker/HsvPicker';
import { Lightbulb } from 'lucide-react';
import { Button } from '../../common/Button/Button';
import { ConfirmModal } from '../../common/ConfirmModal/ConfirmModal';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { LightingPageSwitch } from './LightingPageSwitch';
import {
  getLianLiWirelessLighting,
  setLianLiWirelessChainLighting,
  type LianLiChainLightingApi,
  type LianLiFlexZone,
  type LianLiWirelessChainLighting,
  type LianLiWirelessChainPatch,
  type LianLiWirelessLane,
  type LianLiWirelessLighting,
} from '../../../api/lianli-wireless';
import { fanTypeKey } from './LianLiWirelessFansTab';
import { LIANLI_DEFAULT_COLORS as DEFAULT_COLORS, LianLiChainEffectControls, effectLabel } from './LianLiChainEffectControls';
import { applyChainPatch, canMerge, lianLiChainLightingAnchor, mergeLeaderMac, moveInSequence, numberDuplicateTitles, patchAffectsLeader, sortBySequence } from './lianliChainUtils';
import { useTranslation } from '../../../lib/i18n';
import styles from './LianLiDevicePage.module.scss';

const WIRELESS_LIGHTING_API: LianLiChainLightingApi = {
  get: () => getLianLiWirelessLighting(),
  set: (mac, patch) => setLianLiWirelessChainLighting(mac, patch),
};

// The longest a write in flight keeps reads from applying.
const WRITE_HOLD_MS = 10000;

const MODE_CUSTOM = 'custom';
const MODE_PER_LANE = 'perLane';
const MODE_PER_ZONE = 'perZone';
const DEFAULT_LANE_MODE = 'rainbow';
const DEFAULT_EFFECT = 'rainbow';

type Translate = ReturnType<typeof useTranslation>['t'];

function chainTitle(t: Translate, chain: LianLiWirelessChainLighting): string {
  return chain.kind === 'strimer'
    ? chain.model
    : t(`devices.lianli-wireless.${fanTypeKey(chain.fanType)}` as Parameters<Translate>[0]);
}

/** The P28 V2 receiver: always driven by the Lighting page, with no stored effects, merge or motherboard ARGB. */
export const isP28Chain = (chain: LianLiWirelessChainLighting, flex: boolean): boolean =>
  flex && (chain.family ? chain.family === 'p28v2' : fanTypeKey(chain.fanType) === 'fanTypeP28v2');

function lanesOf(chain: LianLiWirelessChainLighting): LianLiWirelessLane[] {
  return Array.from({ length: chain.lanes }, (_, i) => chain.laneSettings[i] ?? {
    mode: DEFAULT_LANE_MODE,
    direction: 0,
    color: DEFAULT_COLORS[i % DEFAULT_COLORS.length],
  });
}

const ZONE_LABEL_KEYS: Record<LianLiFlexZone['id'], string> = {
  up: 'devices.lianli-flex.zoneUp',
  down: 'devices.lianli-flex.zoneDown',
  center: 'devices.lianli-flex.zoneCenter',
  inner: 'devices.lianli-flex.zoneInner',
  outer: 'devices.lianli-flex.zoneOuter',
};

interface LianLiWirelessLightingTabProps {
  onSectionNavigate?: (section: string) => void;
  /** The lighting endpoints of the device family; the wireless ones by default. */
  api?: LianLiChainLightingApi;
  /** Rendered above the chains, for example a group control; it receives the chains as last read and each unit's name on this page. */
  header?: (chains: readonly LianLiWirelessChainLighting[], names: ReadonlyMap<string, string>) => ReactNode;
  /** The wired fans are synced as a group, so their own look controls do nothing. */
  syncOn?: boolean;
  /** Runs once every write in flight has settled and the units are read back, accepted or not, for views that mirror them. */
  onSettled?: () => void;
  /** A change here re-reads the chains, after a write made outside this tab. */
  reloadSignal?: number;
  /** Runs when a move changes the light sequence, with the new order of the chains' MACs. */
  onSequence?: (macs: string[]) => void;
  /** The service's name per unit MAC (Flex); a unit without one is numbered by sequence. */
  unitNames?: ReadonlyMap<string, string>;
}

/** Per-chain animation picker for the Strimer cables and fan chains bound to the controller. */
export function LianLiWirelessLightingTab({ onSectionNavigate, api = WIRELESS_LIGHTING_API, header, syncOn = false, onSettled, reloadSignal, onSequence, unitNames }: LianLiWirelessLightingTabProps) {
  const { t } = useTranslation();
  const [data, setData] = useState<LianLiWirelessLighting | null>(null);
  const aliveRef = useRef(true);

  // Send order of reads: a response is applied only if no later-sent one was.
  const sentRef = useRef(0);
  // Writes still awaiting the service; a read answered meanwhile predates their previews, so it is dropped.
  // A write the service never answers counts as settled after WRITE_HOLD_MS, so it cannot block reads for good.
  const inFlightRef = useRef(0);
  const holdTimersRef = useRef(new Set<number>());

  const refresh = useCallback(async () => {
    const seq = ++sentRef.current;
    let d: LianLiWirelessLighting | null = null;
    try {
      d = await api.get();
    } catch {
      // A failed read leaves the screen as it is.
    }
    if (aliveRef.current && d && seq === sentRef.current && inFlightRef.current === 0) setData(d);
  }, [api]);

  // The service may change more than the patch (a merge or Lighting-page switch moves other units), so read it back.
  const settleRead = useCallback(async () => {
    try {
      await refresh();
    } finally {
      onSettled?.();
    }
  }, [refresh, onSettled]);

  // Returns the call that ends the write. One read follows the last write to settle, so a half-applied batch
  // (a move sends one write per unit) never replaces a preview.
  const beginWrite = useCallback(() => {
    inFlightRef.current += 1;
    let state: 'open' | 'expired' | 'done' = 'open';
    const timer = window.setTimeout(() => {
      holdTimersRef.current.delete(timer);
      if (state !== 'open') return;
      state = 'expired';
      inFlightRef.current -= 1;
      if (inFlightRef.current === 0) void settleRead();
    }, WRITE_HOLD_MS);
    holdTimersRef.current.add(timer);
    return async () => {
      window.clearTimeout(timer);
      holdTimersRef.current.delete(timer);
      const expired = state === 'expired';
      state = 'done';
      // An expired write already left the count, so it only asks for one more read.
      if (!expired) inFlightRef.current -= 1;
      // While another write is in flight, that batch's own settle covers the read and the report.
      if (inFlightRef.current > 0) return;
      await settleRead();
    };
  }, [settleRead]);

  useEffect(() => {
    aliveRef.current = true;
    void refresh();
    const onFocus = () => { void refresh(); };
    window.addEventListener('focus', onFocus);
    return () => {
      aliveRef.current = false;
      window.removeEventListener('focus', onFocus);
    };
  }, [refresh]);

  useEffect(() => {
    const timers = holdTimersRef.current;
    return () => {
      for (const timer of timers) window.clearTimeout(timer);
      timers.clear();
    };
  }, []);

  const firstSignalRef = useRef(true);
  useEffect(() => {
    if (firstSignalRef.current) { firstSignalRef.current = false; return; }
    void refresh();
  }, [reloadSignal, refresh]);

  const preview = useCallback((mac: string, patch: LianLiWirelessChainPatch) => {
    setData(prev => prev && {
      ...prev,
      // A named leader may no longer hold once the merge, the effect or the order changes.
      mergeLeaderMac: patchAffectsLeader(patch) ? undefined : prev.mergeLeaderMac,
      chains: prev.chains.map(c => (c.mac === mac ? applyChainPatch(c, patch) : c)),
    });
  }, []);

  const commit = useCallback(async (mac: string, patch: LianLiWirelessChainPatch) => {
    preview(mac, patch);
    const endWrite = beginWrite();
    try {
      // effectMode is derived by the service; it only feeds the preview.
      await api.set(mac, { ...patch, effectMode: undefined });
    } catch {
      // The read after the write shows what the service kept.
    } finally {
      await endWrite();
    }
  }, [api, preview, beginWrite]);

  const reset = useCallback(async (mac: string) => {
    const endWrite = beginWrite();
    try {
      return (await api.reset?.(mac)) ?? false;
    } catch {
      return false;
    } finally {
      await endWrite();
    }
  }, [api, beginWrite]);

  const move = useCallback((mac: string, delta: -1 | 1) => {
    if (!data) return;
    const moves = moveInSequence(data.chains, mac, delta);
    if (moves.length > 0) {
      const next = data.chains.map(c => ({ ...c, sortIndex: moves.find(m => m.mac === c.mac)?.sortIndex ?? c.sortIndex }));
      onSequence?.(sortBySequence(next).map(c => c.mac));
    }
    for (const { mac: m, sortIndex } of moves) void commit(m, { sortIndex });
  }, [data, commit, onSequence]);

  if (!data) return null;
  const chains = sortBySequence(data.chains);
  // The service names the leader when it can; otherwise the same rule applies here.
  const leaderMac = data.mergeLeaderMac !== undefined ? data.mergeLeaderMac : mergeLeaderMac(chains);
  const flex = api !== WIRELESS_LIGHTING_API;
  const leader = chains.find(c => c.mac === leaderMac);
  // Units of one model read the same, so repeated titles are numbered in sequence order.
  const numbered = numberDuplicateTitles(chains.map(c => chainTitle(t, c)));
  const titles = chains.map((c, i) => unitNames?.get(c.mac) ?? numbered[i]);
  const names = new Map(chains.map((c, i) => [c.mac, titles[i]]));
  const leaderTitle = leader && titles[chains.indexOf(leader)];
  return (
    <>
      {header?.(chains, names)}
      {chains.map((chain, i) => (
        <ChainSection
          key={chain.mac}
          chain={chain}
          title={titles[i]}
          laneModes={data.laneModes}
          onPreview={patch => preview(chain.mac, patch)}
          onCommit={patch => { void commit(chain.mac, patch); }}
          followsTitle={leader && leader.mac !== chain.mac ? leaderTitle : undefined}
          onReset={api.reset ? () => reset(chain.mac) : undefined}
          onMove={chains.length > 1 && chain.sortIndex !== undefined ? delta => move(chain.mac, delta) : undefined}
          first={i === 0}
          flex={flex}
          synced={syncOn && chain.supportsZones === true && !isP28Chain(chain, flex)}
          last={i === chains.length - 1}
          onSectionNavigate={onSectionNavigate}
        />
      ))}
    </>
  );
}

interface ChainSectionProps {
  chain: LianLiWirelessChainLighting;
  /** The unit's name on this page, numbered when several share a model. */
  title: string;
  laneModes: string[];
  onPreview: (patch: LianLiWirelessChainPatch) => void;
  onCommit: (patch: LianLiWirelessChainPatch) => void;
  /** Present when the family can restore a fan's default look. */
  onReset?: () => Promise<boolean>;
  /** Title of the unit whose look this one follows while merged, when it is not the leader. */
  followsTitle?: string;
  /** Present when the fans have an order to set. */
  onMove?: (delta: -1 | 1) => void;
  first: boolean;
  last: boolean;
  /** The chain is a wired Flex unit, not an RF wireless one. */
  flex: boolean;
  /** The group sync drives this fan's look. */
  synced: boolean;
  onSectionNavigate?: (section: string) => void;
}

function ChainSection({ chain, title, laneModes, onPreview, onCommit, onReset, followsTitle, onMove, first, last, flex, synced, onSectionNavigate }: ChainSectionProps) {
  const { t } = useTranslation();
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetFailed, setResetFailed] = useState(false);
  const p28 = isP28Chain(chain, flex);
  const lightingPage = chain.mode === MODE_CUSTOM;
  // With no saved choice the switch shows what the chain reports it is doing.
  const argbOn = !p28 && (chain.motherboardArgb ?? chain.playingMotherboardArgb === true);
  // Effect controls do nothing while the chain plays its motherboard input.
  const locked = lightingPage || argbOn;
  // The animation the chain plays when the Lighting page is not driving it.
  const effectKey = lightingPage ? chain.effectMode ?? DEFAULT_EFFECT : chain.mode;
  // A merged unit that is not the leader plays the leader's look, so its own look fields do nothing.
  const follower = !synced && chain.merge === true && canMerge(chain) && followsTitle !== undefined;
  const lookLocked = locked || follower || synced;
  const perLane = chain.supportsPerLane && effectKey === MODE_PER_LANE;
  const perZone = chain.supportsZones === true && !p28 && effectKey === MODE_PER_ZONE;

  const effectOptions = chain.modes.map(e => ({ value: e.key, label: effectLabel(t, e.key) }));
  // The choices that are not effects come first, set apart from the effect list.
  const modeOptions = [
    ...(chain.supportsZones && !p28 ? [{ value: MODE_PER_ZONE, label: t('devices.lianli-flex.modePerZone') }, { value: '', label: '', divider: true }] : []),
    ...effectOptions,
    ...(chain.supportsPerLane ? [{ value: MODE_PER_LANE, label: t('devices.lianli-wireless.strimerModePerLane') }] : []),
  ];
  const directionOptions = [
    { value: '0', label: t('devices.lianli.directionLtr') },
    { value: '1', label: t('devices.lianli.directionRtl') },
  ];

  const lanes = lanesOf(chain);
  const setLane = (i: number, lane: Partial<LianLiWirelessLane>, commit: boolean) => {
    const next = lanes.map((l, idx) => (idx === i ? { ...l, ...lane } : l));
    (commit ? onCommit : onPreview)({ laneSettings: next });
  };

  return (
    <>
    <SettingsSection title={title} boxClassName={styles.sectionBox} anchorId={lianLiChainLightingAnchor(chain.mac)}>
      {!p28 && (chain.argbCableConnected || argbOn) && (
        <SettingToggle
          label={t('devices.motherboardArgb.label')}
          description={t('devices.motherboardArgb.hint')}
          checked={argbOn}
          onChange={on => onCommit({ motherboardArgb: on })}
        />
      )}
      {!p28 && <LightingPageSwitch
        on={lightingPage}
        disabled={argbOn || synced}
        onChange={on => onCommit(on ? { mode: MODE_CUSTOM } : { mode: effectKey, effectMode: effectKey })}
        onSectionNavigate={onSectionNavigate}
      />}

      {p28 ? (
        <SettingRow label={t('devices.lightingPage.setHint')}>
          <Button size="sm" tone="neutral" icon={<Lightbulb size={14} />} onClick={() => onSectionNavigate?.('lighting')}>
            {t('smartLights.colorOnLightingPage')}
          </Button>
        </SettingRow>
      ) : (<>
      <LianLiChainEffectControls
        modes={chain.modes}
        value={{ mode: effectKey, speed: chain.speed, direction: chain.direction, brightness: chain.brightness, colors: chain.colors }}
        modeOptions={modeOptions}
        modeValue={effectKey}
        disabled={lookLocked}
        paletteDimmed={lightingPage || follower || synced}
        trimPalette={chain.supportsZones === true}
        hideBrightness={perZone}
        forceSpeed={perLane}
        onModeChange={v => onCommit({ mode: v, effectMode: v })}
        onPreview={onPreview}
        onCommit={onCommit}
      >
        {synced && <SettingRow label={t('devices.lianli-flex.followsSync')} />}
        {follower && <SettingRow label={t('devices.lianli-flex.followsLeader', { leader: followsTitle })} />}
        {perZone && (chain.zones ?? []).map(zone => (
          <Fragment key={zone.id}>
            <p className={styles.zoneHeading} data-settings-aside="true">
              {t(ZONE_LABEL_KEYS[zone.id] as Parameters<Translate>[0])}
            </p>
            <LianLiChainEffectControls
              modes={chain.modes}
              value={zone}
              modeOptions={effectOptions}
              modeValue={zone.mode}
              disabled={locked || synced}
              paletteDimmed={lightingPage || synced}
              trimPalette
              onModeChange={v => onCommit({ zones: [{ id: zone.id, mode: v }] })}
              onPreview={patch => onPreview({ zones: [{ id: zone.id, ...patch }] })}
              onCommit={patch => onCommit({ zones: [{ id: zone.id, ...patch }] })}
            />
          </Fragment>
        ))}
        {!p28 && (canMerge(chain) || chain.supportsZones) && (
          <SettingToggle
            label={t('devices.lianli-wireless.merge')}
            description={canMerge(chain) || !chain.supportsZones
              ? t(chain.supportsZones ? 'devices.lianli-flex.mergeHint' : 'devices.lianli-wireless.mergeHint')
              : t('devices.lianli-flex.mergeNeedsEffect')}
            checked={chain.merge ?? false}
            onChange={on => onCommit({ merge: on })}
            disabled={locked || synced || (chain.supportsZones === true && !canMerge(chain))}
          />
        )}
      </LianLiChainEffectControls>
      </>)}

      {chain.upDownSwap != null && (
        <SettingToggle
          label={t('devices.lianli-flex.upDownSwap')}
          description={t('devices.lianli-flex.upDownSwapHint')}
          checked={chain.upDownSwap}
          onChange={on => onCommit({ upDownSwap: on })}
          disabled={argbOn}
        />
      )}

      {onMove && (
        <SettingRow label={t('devices.lianli-flex.lightSequence')} description={t('devices.lianli-flex.lightSequenceHint')}>
          <Button size="sm" tone="neutral" disabled={first} onClick={() => onMove(-1)}>
            {t('devices.lianli-wireless.orderMoveLeft')}
          </Button>
          <Button size="sm" tone="neutral" disabled={last} onClick={() => onMove(1)}>
            {t('devices.lianli-wireless.orderMoveRight')}
          </Button>
        </SettingRow>
      )}

      {onReset && !p28 && (
        <SettingRow label={t('devices.lianli-flex.resetLighting')} description={t('devices.lianli-flex.resetLightingHint')}>
          <Button size="sm" tone="neutral" onClick={() => { setResetFailed(false); setConfirmReset(true); }}>
            {t('devices.lianli-flex.resetLightingButton')}
          </Button>
        </SettingRow>
      )}
      {resetFailed && (
        <p className={styles.customNote} role="alert" data-settings-aside="true">
          {t('devices.lianli-flex.resetFailed')}
        </p>
      )}

      {perLane && lanes.map((lane, i) => (
        <div key={i} className={`${styles.colorBlock} ${lightingPage ? styles.rowDisabled : ''}`} data-settings-aside="true">
          <SettingSelect
            label={t('devices.lianli-wireless.strimerLaneN', { n: i + 1 })}
            value={lane.mode}
            onChange={v => setLane(i, { mode: v }, true)}
            options={laneModes.map(key => ({ value: key, label: effectLabel(t, key) }))}
            disabled={locked}
          />
          <SettingSelect
            label={t('devices.lianli.lightingDirection')}
            value={String(lane.direction)}
            onChange={v => setLane(i, { direction: Number(v) }, true)}
            options={directionOptions}
            disabled={locked}
          />
          <HsvPicker
            value={lane.color}
            onPreview={(hex: string) => setLane(i, { color: hex }, false)}
            onCommit={(hex: string) => setLane(i, { color: hex }, true)}
          />
        </div>
      ))}
    </SettingsSection>

    <ConfirmModal
      open={confirmReset}
      title={t('devices.lianli-flex.resetConfirmTitle')}
      message={t(lightingPage ? 'devices.lianli-flex.resetConfirmMessageLightingPage' : 'devices.lianli-flex.resetConfirmMessage')}
      destructive={false}
      confirmLabel={t('devices.lianli-flex.resetLighting')}
      onCancel={() => setConfirmReset(false)}
      onConfirm={() => { setConfirmReset(false); void onReset?.().then(ok => setResetFailed(!ok)); }}
    />
    </>
  );
}
