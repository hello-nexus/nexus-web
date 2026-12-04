import { useCallback, useEffect, useId, useRef, useState, type ReactElement } from 'react';
import { Ellipsis, MonitorSmartphone, Pencil, RotateCcw } from 'lucide-react';
import { SettingsSection, SettingsBlock } from '../../common/SettingsSection/SettingsSection';
import { SettingRow, SettingToggle, type SettingState } from '../../common/SettingRow/SettingRow';
import { Button } from '../../common/Button/Button';
import { ConfirmModal } from '../../common/ConfirmModal/ConfirmModal';
import { DEVICE_NAME_MAX_LENGTH, EditableText, type EditableTextHandle } from '../../common/Editable/EditableText';
import { DeviceContextMenu, type DeviceMenuItem } from '../../common/DeviceCanvas/DeviceContextMenu';
import { HoverTooltip } from '../../common/HoverTooltip/HoverTooltip';
import { Notice } from '../../common/Notice/Notice';
import {
  bindLianLiWirelessFan,
  unbindLianLiWirelessFan,
  identifyLianLiWirelessFan,
  setLianLiWirelessLockBound,
  type LianLiWirelessFan,
  type LianLiFansState,
} from '../../../api/lianli-wireless';
import { fetchFanChannels, renameFan } from '../../../api/cooling';
import { useTopicCallback } from '../../../hooks/useMultiplexSocket';
import { useTranslation } from '../../../lib/i18n';
import { WIRELESS_DEVICE_PREFIX } from '../../../panel/widgets/lighting/page/firmwareChains';
import styles from './LianLiWirelessDevicePage.module.scss';

// Bind/unbind converge on the service in ~2-6s; give up waiting for the
// state poll to confirm it and let the poll speak for itself past this.
const BIND_PENDING_TIMEOUT_MS = 10000;


// A lock change is held until a polled state confirms it; past this the poll speaks for itself.
const LOCK_PENDING_TIMEOUT_MS = 6000;

type BindAction = 'bind' | 'unbind';

/** The service's refusal text for a unit another live controller holds; any other reason shows the generic message. */
const HELD_BY_MASTER_REASON = 'held by a live master';

/** Fan subtype (fans_type[0]) -> i18n key suffix naming the product line; same ranges as the service's fan families. */
export function fanTypeKey(fanType: number):
  | 'fanTypeSlv3Lcd' | 'fanTypeSlv3Led' | 'fanTypeTlv2' | 'fanTypeTlLcd' | 'fanTypeSlInfinity' | 'fanTypeCl'
  | 'fanTypeRl120' | 'fanTypeSlInfFlex' | 'fanTypeTlFlex' | 'fanTypeSlv4' | 'fanTypeP28v2' | 'fanTypeClv2' | 'fanTypeGeneric' {
  if (fanType >= 24 && fanType <= 26) return 'fanTypeSlv3Lcd';
  if (fanType >= 20 && fanType <= 23) return 'fanTypeSlv3Led';
  if (fanType === 27 || (fanType >= 32 && fanType <= 35)) return 'fanTypeTlLcd';
  if (fanType >= 28 && fanType <= 31) return 'fanTypeTlv2';
  if (fanType >= 36 && fanType <= 39) return 'fanTypeSlInfinity';
  if (fanType === 40) return 'fanTypeRl120';
  if (fanType === 41 || fanType === 42) return 'fanTypeCl';
  if (fanType >= 43 && fanType <= 50) return 'fanTypeSlInfFlex';
  if (fanType >= 51 && fanType <= 58) return 'fanTypeTlFlex';
  if (fanType >= 59 && fanType <= 62) return 'fanTypeSlv4';
  if (fanType === 63) return 'fanTypeP28v2';
  if (fanType === 126 || fanType === 127) return 'fanTypeClv2';
  return 'fanTypeGeneric';
}

/** A device record is a fan chain when dev_type is 0 (the SL-V3 chains report 0,
 *  with the sub-family in fans_type[0]) or a fan's own DevTypes value. Standalone
 *  non-fan devices report their category in dev_type. */
export function isFanDevice(devType: number): boolean {
  return devType === 0 || (devType >= 20 && devType <= 63) || devType === 126 || devType === 127;
}

export function isHydroShiftDevice(devType: number): boolean {
  return devType === 10 || devType === 11;
}

/** A Strimer cable: no fan ports, so no PWM cable either. */
function isStrimerDevice(devType: number): boolean {
  return devType >= 1 && devType <= 9;
}

/** The firmware echoes this duty byte on a port that follows the motherboard PWM header. */
const PWM_FOLLOW_MOTHERBOARD = 6;

/** A populated port of the chain follows the motherboard header, which needs the chain's PWM cable. */
function followsMotherboard(fan: LianLiWirelessFan): boolean {
  return fan.pwm.slice(0, Math.max(fan.fanCount, 1)).some(v => v === PWM_FOLLOW_MOTHERBOARD);
}

/** Fans across all listed units: a Flex receiver is one unit with several fans, so the unit count undercounts. */
export function totalFanCount(fans: readonly Pick<LianLiWirelessFan, 'fanCount'>[]): number {
  return fans.reduce((sum, fan) => sum + Math.max(1, fan.fanCount), 0);
}

/** Deep-link anchor of a device's row on the Devices tab. */
export const lianLiWirelessDeviceAnchor = (mac: string) => `lianli-wireless-device-${mac}`;

/** dev_type (+ fan sub-family) -> i18n key naming the device, so the list says
 *  what each paired device is instead of calling everything a fan. */
export function deviceTypeKey(devType: number, fanType: number):
  ReturnType<typeof fanTypeKey> | 'deviceStrimer' | 'deviceHydroShift' | 'deviceGeneric' {
  if (isStrimerDevice(devType)) return 'deviceStrimer';
  if (isHydroShiftDevice(devType)) return 'deviceHydroShift';
  if (isFanDevice(devType)) return fanTypeKey(fanType);
  return 'deviceGeneric';
}

export interface LianLiWirelessFansTabProps {
  state: LianLiFansState | null;
  refresh: () => Promise<void>;
  /** Wired units: no controller link, bind or lock, only the devices themselves. */
  wired?: boolean;
  /** Flashes one device; the wireless endpoint by default. */
  identify?: (mac: string) => Promise<boolean>;
  /** Opens the panel page of a device that has one, by MAC; undefined when it has none. */
  panelOpener?: (mac: string) => (() => void) | undefined;
  /** Opens the wired LCD Flex page, for a unit it owns. */
  onOpenWiredPage?: () => void;
  onOpenRadioPage?: () => void;
}

/**
 * Devices tab: connection info and every paired or discoverable device with
 * bind/unbind/identify. The shell owns the wireless state poll; this tab owns
 * the per-device interaction and pending state.
 */
export function LianLiWirelessFansTab({ state, refresh, panelOpener, wired = false, identify = identifyLianLiWirelessFan, onOpenWiredPage, onOpenRadioPage }: LianLiWirelessFansTabProps) {
  const { t } = useTranslation();
  const [pending, setPending] = useState<Record<string, BindAction>>({});
  const [identifying, setIdentifying] = useState<Record<string, boolean>>({});
  const [unbindTarget, setUnbindTarget] = useState<string | null>(null);
  // The cooling page's rename store, keyed by the chain's device id. A chain
  // with no cooling channel has no entry, so it offers no rename.
  const [coolingNames, setCoolingNames] = useState<Record<string, string | null>>({});
  // MAC of the chain whose last rename the service refused.
  const [renameFailedMac, setRenameFailedMac] = useState<string | null>(null);
  const [actionError, setActionError] = useState<{ action: BindAction; reason: string } | null>(null);
  const aliveRef = useRef(true);
  const pendingTimeoutsRef = useRef<Record<string, ReturnType<typeof window.setTimeout>>>({});

  const clearPendingTimeout = useCallback((mac: string) => {
    const id = pendingTimeoutsRef.current[mac];
    if (id !== undefined) {
      window.clearTimeout(id);
      delete pendingTimeoutsRef.current[mac];
    }
  }, []);

  const startPending = useCallback((mac: string, action: BindAction) => {
    clearPendingTimeout(mac);
    setPending(prev => ({ ...prev, [mac]: action }));
    pendingTimeoutsRef.current[mac] = window.setTimeout(() => {
      delete pendingTimeoutsRef.current[mac];
      if (!aliveRef.current) return;
      setPending(prev => {
        if (prev[mac] !== action) return prev;
        const next = { ...prev };
        delete next[mac];
        return next;
      });
    }, BIND_PENDING_TIMEOUT_MS);
  }, [clearPendingTimeout]);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      for (const macId of Object.keys(pendingTimeoutsRef.current)) {
        window.clearTimeout(pendingTimeoutsRef.current[macId]);
      }
      pendingTimeoutsRef.current = {};
    };
  }, []);

  // Reconcile pending bind/unbind against the freshly polled state: clear a
  // fan's pending flag once boundToUs reports the action's expected value.
  useEffect(() => {
    if (!state) return;
    setPending(prev => {
      if (Object.keys(prev).length === 0) return prev;
      let changed = false;
      const next = { ...prev };
      for (const fan of state.fans) {
        const action = next[fan.mac];
        if (!action) continue;
        const resolved = (action === 'bind' && fan.boundToUs) || (action === 'unbind' && !fan.boundToUs);
        if (resolved) {
          delete next[fan.mac];
          clearPendingTimeout(fan.mac);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [state, clearPendingTimeout]);

  const loaded = state !== null;
  const lockSupported = !wired && loaded && typeof state.lockBoundDevices === 'boolean';
  const [lockPending, setLockPending] = useState<boolean | null>(null);
  const [lockSaving, setLockSaving] = useState(false);
  const lockTimeoutRef = useRef<ReturnType<typeof window.setTimeout> | undefined>(undefined);
  const lockHintId = useId();
  const lockedNoteId = useId();
  const lockBound = lockPending ?? (lockSupported && state.lockBoundDevices === true);
  const pairingBlocked = lockBound || lockSaving;

  const clearLockPending = useCallback(() => {
    window.clearTimeout(lockTimeoutRef.current);
    lockTimeoutRef.current = undefined;
    setLockPending(null);
  }, []);

  useEffect(() => {
    if (lockPending !== null && state?.lockBoundDevices === lockPending) clearLockPending();
  }, [state, lockPending, clearLockPending]);

  useEffect(() => () => window.clearTimeout(lockTimeoutRef.current), []);

  useEffect(() => {
    if (pairingBlocked) setUnbindTarget(null);
  }, [pairingBlocked]);

  const failPending = useCallback((mac: string) => {
    clearPendingTimeout(mac);
    if (!aliveRef.current) return;
    setPending(prev => {
      if (!(mac in prev)) return prev;
      const next = { ...prev };
      delete next[mac];
      return next;
    });
  }, [clearPendingTimeout]);

  const runBindAction = useCallback((mac: string, action: BindAction) => {
    startPending(mac, action);
    setActionError(null);
    const call: (m: string) => Promise<boolean | string> = action === 'bind' ? bindLianLiWirelessFan : unbindLianLiWirelessFan;
    void call(mac).catch(() => false).then(result => {
      if (result !== true) {
        failPending(mac);
        if (aliveRef.current) setActionError({ action, reason: typeof result === 'string' ? result : '' });
      }
      void refresh();
    });
  }, [startPending, failPending, refresh]);

  const handleBind = useCallback((mac: string) => {
    if (pairingBlocked) return;
    runBindAction(mac, 'bind');
  }, [pairingBlocked, runBindAction]);

  const handleUnbindConfirmed = useCallback(() => {
    const mac = unbindTarget;
    setUnbindTarget(null);
    if (!mac || pairingBlocked) return;
    runBindAction(mac, 'unbind');
  }, [unbindTarget, pairingBlocked, runBindAction]);

  const loadCoolingNames = useCallback(async () => {
    const res = await fetchFanChannels().catch(() => null);
    // A failed read keeps the names already shown; the next signal retries.
    if (!aliveRef.current || !res?.channels) return;
    const next: Record<string, string | null> = {};
    for (const ch of res.channels) {
      if (ch.deviceId?.startsWith(WIRELESS_DEVICE_PREFIX)) next[ch.deviceId] = ch.originalDeviceName != null ? (ch.deviceName ?? null) : null;
    }
    setCoolingNames(next);
  }, []);

  // The names follow the chains the poll reports and any cooling change, so a
  // rename made on the cooling page lands here without a loop of its own.
  const chainKey = state?.fans.map(f => f.mac).join(',') ?? '';
  useEffect(() => { void loadCoolingNames(); }, [loadCoolingNames, chainKey]);
  useTopicCallback('cooling', true, () => { void loadCoolingNames(); });

  // An empty name resets to the hardware label. Nothing is shown as renamed
  // until the service accepts it; a refusal says so and the old name stays.
  const handleRename = useCallback(async (mac: string, name: string) => {
    const res = await renameFan(`${WIRELESS_DEVICE_PREFIX}${mac}`, name.trim()).catch(() => null) as { error?: boolean } | null;
    if (!aliveRef.current) return;
    setRenameFailedMac(!res || res.error === true ? mac : null);
    await loadCoolingNames();
  }, [loadCoolingNames]);

  const handleIdentify = useCallback((mac: string) => {
    setIdentifying(prev => ({ ...prev, [mac]: true }));
    // A wired unit reports `identifying` on its own row, so the local flag only bridges to that state read.
    void identify(mac).then(() => (wired ? refresh() : undefined)).finally(() => {
      if (!aliveRef.current) return;
      setIdentifying(prev => {
        if (!prev[mac]) return prev;
        const next = { ...prev };
        delete next[mac];
        return next;
      });
    });
  }, [identify, wired, refresh]);

  const onLockChange = useCallback(async (next: boolean) => {
    window.clearTimeout(lockTimeoutRef.current);
    setLockPending(next);
    setLockSaving(true);
    const ok = await setLianLiWirelessLockBound(next).catch(() => false);
    if (!aliveRef.current) return;
    setLockSaving(false);
    if (ok) {
      lockTimeoutRef.current = window.setTimeout(() => {
        lockTimeoutRef.current = undefined;
        setLockPending(null);
      }, LOCK_PENDING_TIMEOUT_MS);
    } else {
      clearLockPending();
    }
    try {
      await refresh();
    } catch {
      // The next poll re-reads the state.
    }
  }, [refresh, clearLockPending]);

  return (
    <>
      {/* HoverTooltip never opens on touch, so the lock reason is also written out. */}
      {lockSupported && pairingBlocked && <span id={lockedNoteId} hidden>{t('devices.lianli-wireless.pairingLockedNote')}</span>}
      {lockSupported && pairingBlocked && state?.fans.some(f => !f.boundToUs && !f.wiredOwned) && (
        <SettingsBlock><Notice tone="info" role="status">{t('devices.lianli-wireless.pairingLockedNote')}</Notice></SettingsBlock>
      )}
      {actionError !== null && (
        <SettingsBlock>
          <Notice tone="warning" role="alert" onDismiss={() => setActionError(null)} dismissLabel={t('dashboard.banner.dismiss')}>
            {t(actionError.action === 'unbind' ? 'devices.lianli-wireless.unbindFailed' : actionError.reason === HELD_BY_MASTER_REASON ? 'devices.lianli-wireless.bindHeldByMaster' : 'devices.lianli-wireless.bindFailed')}
          </Notice>
        </SettingsBlock>
      )}
      {!wired && <SettingsSection
        title={t('devices.lianli-wireless.connectionSection')}
        boxClassName={styles.sectionBox}
      >
        <SettingRow label={t('devices.lianli-wireless.masterMac')}>
          <span className={styles.rowValueMono}>{state?.masterMac || '-'}</span>
        </SettingRow>
        <SettingRow label={t('devices.lianli-wireless.channel')}>
          <span className={styles.rowValueMono}>{loaded ? state.channel : '-'}</span>
        </SettingRow>
        <SettingRow label={t('devices.lianli-wireless.txFirmware')}>
          <span className={styles.rowValueMono}>{loaded ? state.txFirmwareVersion : '-'}</span>
        </SettingRow>
        {(!loaded || lockSupported) && (
          <SettingToggle
            label={t('devices.lianli-wireless.lockBoundDevices')}
            description={<span id={lockHintId}>{t('devices.lianli-wireless.lockBoundDevicesHint')}</span>}
            checked={lockBound}
            mixed={!loaded && lockPending === null}
            onChange={next => { void onLockChange(next); }}
            ariaLabel={t('devices.lianli-wireless.lockBoundDevices')}
            disabled={!loaded || lockSaving || lockPending !== null}
          />
        )}
      </SettingsSection>}

      {wired && (
        <SettingsSection title={t('devices.lianli-wireless.connectionSection')} boxClassName={styles.sectionBox}>
          <SettingRow label={t('devices.lianli-flex.linkStatus')}>
            <span className={styles.rowValueMono}>{t(`devices.lianli-flex.link_${state?.linkStatus === 'busy' ? 'busy' : state?.linkStatus === 'none' ? 'none' : 'ok'}` as Parameters<typeof t>[0])}</span>
          </SettingRow>
          <SettingRow label={t('devices.lianli-flex.fansDetected')}>
            <span className={styles.rowValueMono}>{loaded ? totalFanCount(state.fans) : '-'}</span>
          </SettingRow>
        </SettingsSection>
      )}

      <SettingsSection
        title={t(wired ? 'devices.lianli-flex.devicesSection' : 'devices.lianli-wireless.devicesSection')}
        boxClassName={styles.sectionBox}
      >
        {loaded && (state.fans.length > 0
          ? state.fans.map(fan => (
            <DeviceRow
              key={fan.mac}
              fan={fan}
              pending={pending[fan.mac]}
              identifying={!!identifying[fan.mac]}
              wired={wired}
              wiredOwned={!wired && (fan.wiredOwned === true)}
              onOpenWiredPage={onOpenWiredPage}
              onOpenRadioPage={onOpenRadioPage}
              pairingLocked={pairingBlocked}
              lockedNoteId={lockSupported ? lockedNoteId : undefined}
              onBind={handleBind}
              onUnbindRequest={setUnbindTarget}
              onIdentify={handleIdentify}
              customName={coolingNames[`${WIRELESS_DEVICE_PREFIX}${fan.mac}`] ?? undefined}
              onRename={!wired && !fan.wiredOwned && `${WIRELESS_DEVICE_PREFIX}${fan.mac}` in coolingNames ? handleRename : undefined}
              renameFailed={renameFailedMac === fan.mac}
              onOpenPanel={panelOpener?.(fan.mac)}
            />
          ))
          : <p className={styles.emptyNote} data-settings-aside="true">{t('devices.lianli-wireless.noDevicesPaired')}</p>)}
      </SettingsSection>

      <ConfirmModal
        open={unbindTarget != null}
        title={t('devices.lianli-wireless.unbindConfirmTitle')}
        message={t('devices.lianli-wireless.unbindConfirmMessage')}
        confirmLabel={t('devices.lianli-wireless.unbindConfirmLabel')}
        onCancel={() => setUnbindTarget(null)}
        onConfirm={handleUnbindConfirmed}
      />
    </>
  );
}

function DeviceRow({
  fan,
  pending,
  identifying,
  wired,
  wiredOwned,
  onOpenWiredPage,
  onOpenRadioPage,
  pairingLocked,
  lockedNoteId,
  onBind,
  onUnbindRequest,
  onIdentify,
  customName,
  onRename,
  renameFailed,
  onOpenPanel,
}: {
  fan: LianLiWirelessFan;
  pending: BindAction | undefined;
  identifying: boolean;
  wired: boolean;
  /** A wireless-page row for a unit the wired LCD Flex page owns. */
  wiredOwned: boolean;
  onOpenWiredPage?: () => void;
  onOpenRadioPage?: () => void;
  pairingLocked: boolean;
  lockedNoteId: string | undefined;
  onBind: (mac: string) => void;
  onUnbindRequest: (mac: string) => void;
  onIdentify: (mac: string) => void;
  /** The name set on the cooling page, shown in place of the product label. */
  customName?: string;
  /** Present when the chain has a cooling channel to carry the name. */
  onRename?: (mac: string, name: string) => void;
  /** The service refused the last rename of this chain. */
  renameFailed?: boolean;
  onOpenPanel?: () => void;
}) {
  const { t } = useTranslation();
  const typeLabel = t(`devices.lianli-wireless.${deviceTypeKey(fan.devType, fan.fanType)}` as Parameters<typeof t>[0]);
  // The service keeps a bind or unbind pending until the chain echoes it, which outlasts the local timeout during an RX outage.
  const servicePending: BindAction | undefined = fan.pending === 'binding' ? 'bind' : fan.pending === 'unbinding' ? 'unbind' : undefined;
  const activePending = pending ?? servicePending;
  const busy = activePending !== undefined || identifying || fan.identifying === true;
  const nameRef = useRef<EditableTextHandle>(null);
  // seq remounts the menu on every open (it latches its own closing state); the
  // press guard keeps the click that closes it from reopening it.
  const [menuAt, setMenuAt] = useState<{ x: number; y: number; seq: number } | null>(null);
  const menuSeq = useRef(0);
  const openAtPressRef = useRef(false);
  const menuItems = (): DeviceMenuItem[] => {
    const items: DeviceMenuItem[] = [
      { key: 'rename', icon: <Pencil size={14} />, label: t('cooling.fan.rename'), onSelect: () => nameRef.current?.startEditing() },
    ];
    // An empty commit is dropped by the editor, so the menu is the way back to the hardware label.
    if (customName) {
      items.push({ key: 'resetName', icon: <RotateCcw size={14} />, label: t('cooling.fan.resetName'), onSelect: () => onRename?.(fan.mac, '') });
    }
    return items;
  };
  const menuLabel = t('cooling.fan.groupActions', { name: customName || typeLabel });

  const bindLabel = activePending === 'bind'
    ? t('devices.lianli-wireless.binding')
    : t('devices.lianli-wireless.bind');
  const unbindLabel = activePending === 'unbind'
    ? t('devices.lianli-wireless.unbinding')
    : t('devices.lianli-wireless.unbind');
  // A disabled button swallows pointer events, so the tooltip rides a wrapper.
  const lockGuard = (button: ReactElement) => (
    <HoverTooltip body={pairingLocked ? t('devices.lianli-wireless.pairingLockedNote') : ''} side="top">
      <span className={styles.lockGuard}>{button}</span>
    </HoverTooltip>
  );
  const usbState: SettingState = { label: t('devices.lianli-flex.connectedByUsb'), tone: 'accent' };
  const bindState: SettingState | undefined = wired
    ? (fan.receiverBound
      ? (fan.radioBound ? { label: t('devices.lianli-flex.drivenByRadio'), tone: 'accent' } : { label: t('devices.lianli-flex.boundElsewhere'), tone: 'warn' })
      : usbState)
    : wiredOwned
    ? usbState
    : fan.boundToUs
    ? { label: `${t('devices.lianli-wireless.bound')} - ${t('devices.lianli-wireless.slot', { n: fan.slot })}`, tone: 'accent' }
    : { label: t('devices.lianli-wireless.unbound') };
  const lines = [
    !wired && fan.radioDrivesUsb ? t('devices.lianli-flex.usbBoundHint') : null,
    wired && fan.radioBound ? t('devices.lianli-flex.radioBoundHint') : null,
    fan.firmwareVersion ? t('devices.lianli-wireless.firmwareVersion', { v: fan.firmwareVersion }) : null,
    wired && fan.lcdFirmware ? t('devices.lianli-flex.lcdFirmware', { v: fan.lcdFirmware }) : null,
    fan.boundToUs && !isStrimerDevice(fan.devType) && fan.pwmCableConnected === false && followsMotherboard(fan) ? t('devices.lianli-wireless.noPwmCable') : null,
    renameFailed ? t('devices.lianli-wireless.renameFailed') : null,
  ].filter((line): line is string => !!line);
  // One fact per line, so a long screen firmware name does not run on from the receiver's.
  const details = lines.length === 0 ? undefined : (
    <>{lines.map(line => <span key={line} className={styles.detailLine}>{line}</span>)}</>
  );

  return (
    <SettingRow
      anchorId={lianLiWirelessDeviceAnchor(fan.mac)}
      label={onRename ? (
        // Rename lives on the overflow menu; a click on the name stays inert.
        <EditableText
          ref={nameRef}
          value={customName || typeLabel}
          onCommit={name => { if (name !== (customName || typeLabel)) onRename(fan.mac, name); }}
          clickToEdit={false}
          maxLength={DEVICE_NAME_MAX_LENGTH}
          ariaLabel={t('cooling.fan.rename')}
        />
      ) : typeLabel}
      description={details}
      state={bindState}
      labelSuffix={onOpenPanel && (
        <Button size="sm" tone="neutral" icon={<MonitorSmartphone size={14} />} onClick={onOpenPanel}>
          {t('devices.lianli-wireless.managePanel')}
        </Button>
      )}
    >
      {wired ? (fan.radioBound && onOpenRadioPage ? (
        <Button size="sm" tone="neutral" onClick={onOpenRadioPage}>
          {t('devices.lianli-flex.openRadioPage')}
        </Button>
      ) : null) : wiredOwned ? (
        <>
          <Button size="sm" tone="neutral" onClick={onOpenWiredPage}>
            {t('devices.lianli-flex.openWiredPage')}
          </Button>
          {/* An unbound USB unit can be taken onto this PC's radio, the way L-Connect binds it. */}
          {!fan.boundToUs && lockGuard(<Button size="sm" tone="accent" disabled={busy || pairingLocked} aria-describedby={pairingLocked ? lockedNoteId : undefined} onClick={() => onBind(fan.mac)}>
            {bindLabel}
          </Button>)}
        </>
      ) : fan.boundToUs ? (
        lockGuard(<Button size="sm" tone="danger" disabled={busy || pairingLocked} aria-describedby={pairingLocked ? lockedNoteId : undefined} onClick={() => onUnbindRequest(fan.mac)}>
          {unbindLabel}
        </Button>)
      ) : (
        lockGuard(<Button size="sm" tone="accent" disabled={busy || pairingLocked} aria-describedby={pairingLocked ? lockedNoteId : undefined} onClick={() => onBind(fan.mac)}>
          {bindLabel}
        </Button>)
      )}
      {!wiredOwned && (
        <Button size="sm" tone="neutral" disabled={busy} onClick={() => onIdentify(fan.mac)}>
          {identifying || fan.identifying ? t('devices.lianli-flex.identifying') : t('devices.lianli-wireless.identify')}
        </Button>
      )}
      {onRename && (
        <HoverTooltip body={menuLabel} side="top">
          <Button
            size="sm"
            tone="neutral"
            icon={<Ellipsis size={14} />}
            aria-label={menuLabel}
            aria-expanded={menuAt != null}
            onPointerDown={() => { openAtPressRef.current = menuAt != null; }}
            onClick={e => {
              if (openAtPressRef.current) { setMenuAt(null); return; }
              const r = e.currentTarget.getBoundingClientRect();
              setMenuAt({ x: r.left, y: r.bottom, seq: ++menuSeq.current });
            }}
          />
        </HoverTooltip>
      )}
      {menuAt && (
        <DeviceContextMenu key={menuAt.seq} x={menuAt.x} y={menuAt.y} items={menuItems()} onClose={() => setMenuAt(null)} />
      )}
    </SettingRow>
  );
}
