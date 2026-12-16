import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Usb, Monitor, HardDriveDownload, FileText, Cable, BookOpen, Link2 } from 'lucide-react';
import type { ConnectionState } from '../../../hooks/useServiceStatus';
import { useUsbDevices, type UsbDeviceDetail } from '../../../hooks/useUsbDevices';
import { useUnifiedDevices, isSimulatedDevice, type UnifiedDevice } from '../../../hooks/useUnifiedDevices';
import { useOpenRgbDevices } from '../../../hooks/useOpenRgbDevices';
import { useOpenRgbZones } from '../../../hooks/useOpenRgbZones';
import { useFeatureFlags } from '../../../hooks/useUiSettings';
import { groupOpenRgbDevices, openRgbNoticeShown, type OpenRgbDevice } from './openRgbDevices';
import { zoneDeviceFor } from './zoneSizeUtils';
import { OpenRgbZoneSizes } from './OpenRgbZoneSizes';
import { OpenRgbDpiStages } from './OpenRgbDpiStages';
import { DeviceGroupIcon } from '../../../components/common/DeviceGroupIcon/DeviceGroupIcon';
import { useConflictApps } from '../../../hooks/useConflictApps';
import { useConflictGuardedEnable } from '../../../hooks/useConflictGuardedEnable';
import type { DetectedConflict } from '../../../api/conflicts';
import { useFirmwareStatus, type FirmwareStatusItem, type FlashableImage } from '../../../hooks/useFirmwareStatus';
import { useFirmwareUpdates } from '../../../hooks/useFirmwareUpdates';
import { useFlashStatus, type FlashStatus } from '../../../hooks/useFlashStatus';
import { useRecoverConfirm } from '../../../hooks/useFirmwareRecovery';
import { findRecoveryRow, flashMatchesFirmwareRow, flashMatchesRecoverAgain, recoveryAction, recoveryDisplayName, recoveryDone, type RecoverAgainOrigin } from '../../../lib/firmwareRecovery';
import { FirmwareRecoveryBanner } from '../../../components/common/FirmwareRecoveryBanner/FirmwareRecoveryBanner';
import { FlashProgress } from '../../../components/common/FlashProgress/FlashProgress';
import { useSystemSpecs, type SystemSpecs } from '../../../hooks/useSystemSpecs';
import { useTranslation } from '../../../lib/i18n';
import { ViewHeader } from '../../../components/common/ViewHeader/ViewHeader';
import { SectionHeader } from '../../../components/common/SectionHeader/SectionHeader';
import { Button } from '../../../components/common/Button/Button';
import { Select } from '../../../components/common/Select/Select';
import { SystemSpecsPanel } from '../../../components/common/SystemSpecsPanel/SystemSpecsPanel';
import { Toggle } from '../../../components/common/Toggle/Toggle';
import { ServiceRequired } from '../../../components/views/ServiceRequired';
import { SupportedDevicesModal } from '../../../components/common/SupportedDevicesModal/SupportedDevicesModal';
import { DeviceModal } from '../../../components/common/DeviceModal/DeviceModal';
import { Notice } from '../../../components/common/Notice/Notice';
import { DeviceWarningIcon, isRunningAppWarning } from '../../../components/common/DeviceWarningIcon/DeviceWarningIcon';
import { DeviceUpdateIcon } from '../../../components/common/DeviceUpdateIcon/DeviceUpdateIcon';
import { ExperimentalBadge } from '../../../components/common/ExperimentalBadge/ExperimentalBadge';
import { ConflictRunningBadge } from '../../../components/common/ConflictRunningBadge/ConflictRunningBadge';
import { NotRespondingBadge } from '../../../components/common/NotRespondingBadge/NotRespondingBadge';
import { FixLightingModal } from '../../../components/common/FixLightingModal/FixLightingModal';
import { NexusControlConflictModal } from '../../../components/common/NexusControlConflictModal/NexusControlConflictModal';
import { ExperimentalEnableModal } from '../../../components/common/ExperimentalEnableModal/ExperimentalEnableModal';
import { DisplaysView } from '../../../components/views/DisplaysView/DisplaysView';
import { useSearchSignal } from '../../../search/signals';
import { promoteDisplayToPanel, demoteDisplayPanel } from '../../../api/displays';
import { isAssistMode, isAssistViewOnly } from '../../../api/assistTransport';
import { useToast } from '../../../components/common/Toast/Toast';
import styles from './DevicesPage.module.scss';

interface DevicesViewProps {
  serviceOnline: boolean;
  connectionState?: ConnectionState;
  // Click handler for a device card. Dashboard wires this to
  // `navigate('system', 'device', deviceKey)` so the card flow
  // matches the sidebar - clicking a device routes into its dedicated
  // page (PanelDevicePage and the curated device pages) rather than
  // opening a modal in place.
  onDeviceSelect: (deviceKey: string) => void;
  // Controlled tab = the route subtab (so /devices/displays deep-links).
  // Falls back to local state when not routed (dashboard widget reuse).
  tab?: string | null;
  onTabChange?: (tab: string) => void;
  // Opens the Lighting page, the one place that turns lighting on.
  onOpenLighting?: () => void;
}

type TabKey = 'available' | 'displays' | 'firmware' | 'specs';
const TAB_KEYS: readonly string[] = ['available', 'displays', 'firmware', 'specs'];

export function DevicesPage({ serviceOnline, connectionState, onDeviceSelect, tab: routedTab, onTabChange, onOpenLighting }: DevicesViewProps) {
  const { t } = useTranslation();
  const { push } = useToast();
  const assistMode = isAssistMode();
  const assistViewOnly = isAssistViewOnly();
  const [localTab, setLocalTab] = useState<TabKey>('available');
  const rawTab: TabKey = routedTab && TAB_KEYS.includes(routedTab) ? (routedTab as TabKey) : localTab;
  const tab: TabKey = assistMode && rawTab === 'firmware' ? 'available' : rawTab;
  const setTab = (next: TabKey) => {
    setLocalTab(next);
    onTabChange?.(next);
  };
  const [supportedModalOpen, setSupportedModalOpen] = useState(false);
  const [connectedModalOpen, setConnectedModalOpen] = useState(false);
  const [fixLightingFor, setFixLightingFor] = useState<string | null>(null);

  // Search entries open these from anywhere: the palette navigates here
  // first, then the pending signal lands on mount.
  useSearchSignal('devices-connected', useCallback(() => setConnectedModalOpen(true), []));
  useSearchSignal('devices-supported', useCallback(() => setSupportedModalOpen(true), []));

  const availableActive = tab === 'available';
  const { unified, controlDevice } = useUnifiedDevices(serviceOnline && availableActive);
  const { conflicts } = useConflictApps(serviceOnline && availableActive);
  const controlGuard = useConflictGuardedEnable();
  const requestEnable = controlGuard.requestEnable;
  // A promoted-monitor panel row (Xeneon Edge, etc) has no first-party
  // handler to gate through controlDevice - its on/off toggle is the same
  // display promote/demote the Displays tab uses (see DisplaysView.tsx).
  const toggleLink = useCallback((displayId: string, next: boolean) => {
    void (next ? promoteDisplayToPanel(displayId) : demoteDisplayPanel(displayId)).then(result => {
      if (!result) push({ title: t(next ? 'displays.error.promote' : 'displays.error.demote') });
    });
  }, [push, t]);
  // Single USB subscription, reused for both the catalog "detected" highlight
  // and the Connected Devices modal - no second socket subscription.
  const allUsb = useUsbDevices(serviceOnline);
  const firmwareUpdates = useFirmwareUpdates(serviceOnline && !assistMode);
  const { items: firmwareItems, refresh: refreshFirmware } = useFirmwareStatus(serviceOnline && !assistMode && tab === 'firmware');
  const systemSpecs = useSystemSpecs(serviceOnline && tab === 'specs');

  const detectedVidPids = useMemo(() => {
    const set = new Set<string>();
    for (const d of allUsb.devices) {
      set.add(`${d.vendorId.toLowerCase()}:${d.productId.toLowerCase()}`);
    }
    return set;
  }, [allUsb.devices]);

  // Alphabetical by the card label (shortName, the sidebar's name plus its brand), key breaking ties so the order holds across polls.
  const orderedDevices = useMemo(
    () => [...unified].sort((a, b) =>
      a.shortName.localeCompare(b.shortName, undefined, { sensitivity: 'base', numeric: true })
      || a.key.localeCompare(b.key)),
    [unified],
  );

  // No SMBus device (macOS/Linux, an older service) keeps headersShown false,
  // so the tab renders today's single unheaded list.
  const usbDevices = useMemo(() => orderedDevices.filter(d => (d.bus ?? 'usb') === 'usb'), [orderedDevices]);
  const smbusDevices = useMemo(() => orderedDevices.filter(d => d.bus === 'smbus'), [orderedDevices]);
  const { lighting: lightingFeatureOn } = useFeatureFlags();
  const openRgb = useOpenRgbDevices(serviceOnline && availableActive);
  const setOpenRgbControlled = openRgb.setControlled;
  const openRgbZones = useOpenRgbZones(serviceOnline && availableActive);
  const setOpenRgbZoneSize = openRgbZones.setSize;
  const openRgbOff = openRgbNoticeShown(lightingFeatureOn, openRgb.daemonUp);
  // No rows while OpenRGB is off: held-off snapshots would invite toggles that kill a competing app.
  const openRgbDevices = useMemo(() => (openRgbOff ? [] : groupOpenRgbDevices(openRgb.cards)), [openRgbOff, openRgb.cards]);
  const openRgbNotice = openRgb.loaded && openRgbOff;
  const renderOpenRgbCard = useCallback((o: OpenRgbDevice) => {
    // The conflict guard checks one app id: the competing app that is running now.
    const runningConflict = conflicts.find(c => o.conflictAppIds.includes(c.id));
    const device: UnifiedDevice = {
      key: o.key, shortName: o.name, name: o.name, subtitle: '', category: o.iconType ?? '', iconSrc: '',
      connected: true, kind: 'app-device', navigable: false, nexusControlEnabled: o.controlled,
      supportsNexusControl: true, experimental: false, requiresBeta: false, conflictAppId: runningConflict?.id,
      writeHealth: o.writeHealth,
    };
    const zoneDevice = zoneDeviceFor(openRgbZones.devices, o.deviceId);
    return (
      <div key={o.key} className={styles.openRgbEntry}>
        <DeviceCard
          device={device}
          icon={<DeviceGroupIcon id={o.deviceId} iconType={o.iconType} className={styles.rowGlyph} />}
          runningConflict={runningConflict}
          onClick={() => undefined}
          onFixLighting={() => setFixLightingFor(o.name)}
          onToggleControl={next => {
            const apply = () => void setOpenRgbControlled(o.cardIds, next);
            if (next) void requestEnable(device, apply);
            else apply();
          }}
        />
        {o.iconType?.toLowerCase() === 'mouse' && <OpenRgbDpiStages deviceId={o.deviceId} name={o.name} />}
        {zoneDevice && <OpenRgbZoneSizes device={zoneDevice} onSetSize={setOpenRgbZoneSize} onFailed={() => push({ title: t('devices.openrgb.zoneSizeFailed') })} />}
      </div>
    );
  }, [conflicts, setOpenRgbControlled, requestEnable, openRgbZones.devices, setOpenRgbZoneSize, push, t]);
  const headersShown = smbusDevices.length > 0;

  const renderDeviceCard = useCallback((d: UnifiedDevice) => {
    const linkDisplayId = d.kind === 'panel' ? d.panelDevice?.displayId : undefined;
    const onToggleControl = assistViewOnly || !d.supportsNexusControl
      ? undefined
      : linkDisplayId
        ? (next: boolean) => toggleLink(linkDisplayId, next)
        : d.curatedId
          ? (next: boolean) => {
            const enable = () => void controlDevice(d.curatedId as string, next);
            if (next) void requestEnable(d, enable);
            else enable();
          }
          : undefined;
    return (
      <DeviceCard
        key={d.key}
        device={d}
        runningConflict={d.conflictAppId ? conflicts.find(c => c.id === d.conflictAppId) : undefined}
        updateAvailable={!!d.curatedId && !isSimulatedDevice(d) && firmwareUpdates.has(d.curatedId)}
        onClick={() => onDeviceSelect(d.key)}
        onToggleControl={onToggleControl}
        onFixLighting={() => setFixLightingFor(d.shortName)}
      />
    );
  }, [assistViewOnly, conflicts, controlDevice, firmwareUpdates, onDeviceSelect, requestEnable, toggleLink]);

  const tabs = [
    { key: 'available', label: t('devices.tabs.available'), icon: <Usb size={14} /> },
    { key: 'displays', label: t('displays.title'), icon: <Monitor size={14} /> },
    ...(!assistMode ? [{ key: 'firmware', label: t('devices.tabs.firmware'), icon: <HardDriveDownload size={14} /> }] : []),
    { key: 'specs', label: t('devices.tabs.specs'), icon: <FileText size={14} /> },
  ];

  return (
    <section className={styles.devices}>
      <ViewHeader
        title={t('devices.title')}
        tabs={tabs}
        activeTab={tab}
        onTabChange={(k) => setTab(k as TabKey)}
        tabsDisabled={!serviceOnline}
      />

      <div className={`${styles.body} pageBody`}>
        {availableActive ? (
          !serviceOnline ? (
            <ServiceRequired page="nexus" state={connectionState} />
          ) : (
            <>
              <div className={styles.deviceActions}>
                <Button size="sm" tone="neutral" icon={<Cable size={14} />} onClick={() => setConnectedModalOpen(true)}>
                  {t('devices.connected.browse')}
                </Button>
                {serviceOnline && (
                  <Button size="sm" tone="neutral" icon={<BookOpen size={14} />} onClick={() => setSupportedModalOpen(true)}>
                    {t('devices.supported.browse')}
                  </Button>
                )}
              </div>

              {unified.length === 0 ? (
                <div className={styles.empty}>{t('devices.available.none')}</div>
              ) : headersShown ? (
                <>
                  {usbDevices.length > 0 && (
                    <>
                      <SectionHeader className={styles.sectionHeader}>{t('devices.section.usb')}</SectionHeader>
                      <div className={styles.list}>
                        {usbDevices.map(renderDeviceCard)}
                      </div>
                    </>
                  )}
                  <SectionHeader className={styles.sectionHeader}>{t('devices.section.smbus')}</SectionHeader>
                  <div className={styles.list}>
                    {smbusDevices.map(renderDeviceCard)}
                  </div>
                </>
              ) : (
                <div className={styles.list}>
                  {orderedDevices.map(renderDeviceCard)}
                </div>
              )}

              {(openRgbNotice || openRgbDevices.length > 0) && (
                <>
                  <SectionHeader className={styles.sectionHeader}>{t('devices.section.openrgb')}</SectionHeader>
                  {openRgbNotice && (
                    <Notice
                      tone="info"
                      role="status"
                      actions={onOpenLighting && (
                        <Button size="sm" tone="neutral" onClick={onOpenLighting}>{t('devices.openrgb.openLighting')}</Button>
                      )}
                    >
                      {t('devices.openrgb.lightingOff')}
                    </Notice>
                  )}
                  {openRgbDevices.length > 0 && (
                    <div className={styles.list}>
                      {openRgbDevices.map(renderOpenRgbCard)}
                    </div>
                  )}
                </>
              )}

              <div className={styles.missingNotice}>
                <Notice tone="info" role="status">{t('devices.available.missingNotice')}</Notice>
              </div>
            </>
          )
        ) : tab === 'displays' ? (
          <DisplaysView
            serviceOnline={serviceOnline}
            connectionState={connectionState}
            onDeviceSelect={onDeviceSelect}
          />
        ) : tab === 'firmware' ? (
          !serviceOnline ? (
            <ServiceRequired page="nexus" state={connectionState} />
          ) : (
            <FirmwarePanel items={firmwareItems} onRetryCheck={refreshFirmware} />
          )
        ) : !serviceOnline ? (
          <ServiceRequired page="nexus" state={connectionState} />
        ) : (
          <SpecsPanel specs={systemSpecs.specs} />
        )}
      </div>

      <SupportedDevicesModal
        open={supportedModalOpen}
        onClose={() => setSupportedModalOpen(false)}
        // eslint-disable-next-line i18next/no-literal-string -- catalog source enum
        source="all"
        detectedVidPids={detectedVidPids}
      />

      <ConnectedDevicesModal
        open={connectedModalOpen}
        onClose={() => setConnectedModalOpen(false)}
        devices={allUsb.devices}
        loading={allUsb.loading}
        onRefresh={allUsb.refresh}
      />

      <ExperimentalEnableModal
        open={controlGuard.experimental !== null}
        onConfirm={controlGuard.confirmExperimental}
        onCancel={controlGuard.cancelExperimental}
      />

      <NexusControlConflictModal
        pending={controlGuard.pending}
        onConfirm={controlGuard.confirm}
        onCancel={controlGuard.cancel}
      />

      <FixLightingModal open={fixLightingFor !== null} onClose={() => setFixLightingFor(null)} deviceName={fixLightingFor ?? undefined} />
    </section>
  );
}

interface ConnectedDevicesModalProps {
  open: boolean;
  onClose: () => void;
  devices: UsbDeviceDetail[];
  loading: boolean;
  onRefresh: () => void;
}

// Every USB device currently attached to this PC, including ones without
// Nexus support. Lives behind a header button (not a tab) since it's a
// diagnostics surface, not part of the primary device flow.
function ConnectedDevicesModal({ open, onClose, devices, loading, onRefresh }: ConnectedDevicesModalProps) {
  const { t } = useTranslation();
  const sorted = useMemo(
    () => [...devices].sort((a, b) => (a.name || '').localeCompare(b.name || '')),
    [devices],
  );
  return (
    <DeviceModal open={open} onClose={onClose} fit title={t('devices.connected.browse')}>
      <p className={styles.explainer}>{t('devices.connected.description')}</p>
      <UsbPanel devices={sorted} loading={loading} onRefresh={onRefresh} />
    </DeviceModal>
  );
}

function DeviceCard({
  device, icon, runningConflict, updateAvailable, onClick, onToggleControl, onFixLighting,
}: {
  device: UnifiedDevice;
  /** Replaces the mask icon for rows whose art is a component, not an SVG url. */
  icon?: ReactNode;
  /** The device's competing app, when the watcher reports it running. */
  runningConflict?: DetectedConflict;
  updateAvailable?: boolean;
  onClick: () => void;
  onToggleControl?: (next: boolean) => void;
  /** Opens the Fix lighting flow from the not-responding chip. */
  onFixLighting?: () => void;
}) {
  const { t } = useTranslation();
  // Connection state is the dimmed card and category is the icon, so a
  // simulated, beta-locked, off shared-bus or on Memory device is what's
  // left for a second line, in that order of precedence.
  const busControlOff = device.bus != null && device.bus !== 'usb'
    && device.supportsNexusControl && !device.nexusControlEnabled;
  const memoryControlOn = device.curatedId === 'smbus-dram'
    && device.supportsNexusControl && device.nexusControlEnabled;
  const meta = isSimulatedDevice(device)
    ? t('devices.simulated')
    : device.requiresBeta ? t('devices.requiresBeta.short')
      : busControlOff ? t('devices.busControlOff')
        : memoryControlOn ? t('devices.smbusDram.controlOn') : '';
  const body = (
    <>
      <span className={styles.rowIconTile} data-assist-allow={device.navigable ? 'true' : undefined}>
        {/* Decorative: the only available label is the service's raw
            untranslated category enum. */}
        {icon ?? (
          <span
            className={styles.rowIcon}
            aria-hidden
            style={{ ['--icon-url' as string]: `url(${device.iconSrc})` }}
          />
        )}
      </span>
      <div className={styles.rowInfo} data-assist-allow={device.navigable ? 'true' : undefined}>
        <span className={styles.rowName}>{device.shortName}</span>
        {meta && <span className={styles.rowMeta}>{meta}</span>}
      </div>
      {device.warning && !(runningConflict && isRunningAppWarning(device.warning)) && <DeviceWarningIcon code={device.warning} chip />}
      {updateAvailable && <DeviceUpdateIcon chip />}
      {runningConflict && <ConflictRunningBadge appName={runningConflict.displayName} />}
      {/* A running competing app explains the failed writes, so its chip takes the slot. */}
      {device.writeHealth === 'failing' && device.nexusControlEnabled && device.connected && !runningConflict && onFixLighting && <NotRespondingBadge onClick={onFixLighting} />}
      {device.experimental && <ExperimentalBadge />}
      {onToggleControl && (
        // Stop click + keydown so toggling the control doesn't also fire the
        // card's onClick / Enter-key navigation.
        <span
          className={styles.controlGroup}
          onClick={e => e.stopPropagation()}
          onKeyDown={e => e.stopPropagation()}
        >
          <span className={styles.controlLabel}><Link2 size={13} aria-hidden />{t('devices.nexusControl')}</span>
          <Toggle
            checked={device.nexusControlEnabled}
            onChange={onToggleControl}
            disabled={device.requiresBeta}
            ariaLabel={t('devices.nexusControl')}
          />
        </span>
      )}
    </>
  );

  const stateClass = device.connected ? '' : styles.disconnected;
  const controlOffClass = onToggleControl && !device.nexusControlEnabled ? ` ${styles.controlOff}` : '';

  // Non-navigable devices (e.g. the MiniHub - controlled from Cooling/Lighting,
  // no dedicated page) render as a static status card: shown for visibility,
  // but not a button that deep-links into an empty page.
  if (!device.navigable) {
    return <div className={`${styles.card} ${styles.staticCard} ${stateClass}${controlOffClass}`}>{body}</div>;
  }

  return (
    <div
      className={`${styles.card} ${stateClass}${controlOffClass}`}
      data-assist-allow-self="true"
      onClick={onClick}
      role="button"
      tabIndex={0}
      onKeyDown={e => { if (e.key === 'Enter') onClick(); }}
    >
      {body}
    </div>
  );
}

interface FirmwarePanelProps {
  items: FirmwareStatusItem[];
  onRetryCheck: () => void | Promise<void>;
}

// Device glyphs keyed by the firmware status deviceType (= IDeviceHandler.Id).
const FW_ICONS: Record<string, string> = {
  cnvs: '/assets/devices/cnvs.svg',
  qseries: '/assets/devices/q60.svg',
  y70: '/assets/devices/y70.svg',
  'fan-hub': '/assets/devices/ibuypower.svg',
  np50: '/assets/devices/np50.svg',
  smarthub: '/assets/devices/smarthub.svg',
};
const FW_FALLBACK_ICON = '/assets/devices/device.svg';

// Gates the dev-only firmware version picker (re-flash / downgrade /
// cross-branch). __DEV_TOOLS__ is a build define (DEV_TOOLS=1) and
// import.meta.env.DEV covers the dev server - both are statically false in a
// release build, so esbuild dead-code-eliminates the brick-capable picker.
const DEV_TOOLS = import.meta.env.DEV || __DEV_TOOLS__;

// Centralized firmware-update surface. Lists each connected supported device
// with the version it's running; the available/bundled version is surfaced in
// the Status column. The Install action flashes the latest bundled image via
// the dfu-util flasher; downgrade / cross-branch re-flashing lives behind
// DEV_TOOLS (see above) and is absent from release builds.
function FirmwarePanel({ items, onRetryCheck }: FirmwarePanelProps) {
  const { t } = useTranslation();
  const { status, startFlash, refresh: refreshFlash } = useFlashStatus(true);
  const anyFlashing = !!status?.active;
  const recoveryRow = findRecoveryRow(items);
  const {
    request: requestRecover, requestChoose, modal: recoverModal, startedType, recoverAgainOrigin, clearRecoverAgainOrigin,
  } = useRecoverConfirm(() => { void refreshFlash(); }, status, undefined, recoveryRow);
  const flashFromRow = useCallback((deviceType: string, version: string) => {
    clearRecoverAgainOrigin();
    return startFlash(deviceType, version);
  }, [clearRecoverAgainOrigin, startFlash]);

  const flashPhase = status?.active ? '' : status?.phase;
  useEffect(() => {
    if (flashPhase === 'done' || flashPhase === 'failed') void onRetryCheck();
  }, [flashPhase, onRetryCheck]);

  return (
    <>
      <FirmwareRecoveryBanner item={recoveryRow} status={status} devTools={DEV_TOOLS} startedType={startedType} onRecover={requestRecover} onChoose={requestChoose} />
      {recoverModal}
      {items.length === 0 ? (
        <div className={styles.empty}>{t('devices.firmware.empty')}</div>
      ) : (
        <div className={styles.usbTableWrap}>
          <table className={`${styles.usbTable} ${styles.fwTable}`}>
            <thead>
              <tr>
                <th>{t('devices.firmware.column.device')}</th>
                <th>{t('devices.firmware.column.current')}</th>
                <th>{t('devices.firmware.column.status')}</th>
              </tr>
            </thead>
            <tbody>
              {items.map(d => (
                <FirmwareRow
                  key={d.needsRecovery ? `recovery:${d.deviceType}` : d.deviceType}
                  item={d}
                  status={status}
                  anyFlashing={anyFlashing}
                  onFlash={flashFromRow}
                  startedType={startedType}
                  recoverAgainOrigin={recoverAgainOrigin}
                  onRecover={requestRecover}
                  onChoose={requestChoose}
                  onRetryCheck={onRetryCheck}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

interface FirmwareRowProps {
  item: FirmwareStatusItem;
  status: FlashStatus | null;
  anyFlashing: boolean;
  onFlash: (deviceType: string, version: string) => void | Promise<void>;
  onRecover: (item: FirmwareStatusItem, pick?: { firmwareType: string; version: string }) => void;
  onChoose: (item: FirmwareStatusItem, again?: boolean) => void;
  startedType: string | null;
  recoverAgainOrigin: RecoverAgainOrigin | null;
  onRetryCheck: () => void | Promise<void>;
}

function FirmwareRow({ item, status, anyFlashing, onFlash, onRecover, onChoose, startedType, recoverAgainOrigin, onRetryCheck }: FirmwareRowProps) {
  const { t } = useTranslation();
  const icon = FW_ICONS[item.deviceType] ?? FW_FALLBACK_ICON;

  // Dev cross-branch picker: index into all images this device can flash.
  const images = item.devImages.length > 0
    ? item.devImages
    : item.availableVersions.map(v => ({ firmwareType: item.firmwareType, version: v }));
  const [sel, setSel] = useState(0);
  const chosen = images[sel] ?? images[0];

  // A flash matches this row if it targets the connected variant or any sibling
  // image this device can flash (dev cross-branch picker).
  const matches = flashMatchesFirmwareRow(item, status, recoverAgainOrigin);
  const flashing = !!status?.active && matches;
  // The service reports a failed flash only as an English string; a recovery flash shows the localized generic text instead.
  const recoveryFlash = item.needsRecovery || flashMatchesRecoverAgain(item, status)
    || (recoverAgainOrigin != null && status?.deviceType === recoverAgainOrigin.deviceType);
  const lastError = (!status?.active && matches && status?.phase === 'failed')
    ? ((recoveryFlash ? '' : status?.error) || t('devices.firmware.flash.failed'))
    : '';

  // Just-flashed bridge. Between a successful flash completing and the firmware
  // status refreshing (the device re-enumerates → `devices` topic refetch), the
  // cached item still reports the OLD version. Without this, the row would flash
  // the stale "update available" prompt again before settling on "up to date".
  // While we wait, trust the verified flash result: show the written version as
  // installed and suppress the update prompt.
  const awaitingRefresh = matches && !status?.active
    && status?.phase === 'done' && !!status?.success
    && item.currentVersion !== status.version;
  const installedVersion = awaitingRefresh ? status!.version : item.currentVersion;
  // A just-flashed row already knows its verified version, so a failed check must
  // not overwrite the bridge's "up to date" with "couldn't check".
  const checkFailed = !!item.availableUnknown && !awaitingRefresh;
  const [retrying, setRetrying] = useState(false);
  const retryCheck = useCallback(async () => {
    if (retrying) return;
    setRetrying(true);
    try {
      await onRetryCheck();
    } finally {
      setRetrying(false);
    }
  }, [onRetryCheck, retrying]);

  return (
    <tr>
      <td className={styles.usbName}>
        <span className={styles.fwDeviceCell}>
          <span
            className={styles.fwDeviceIcon}
            role="img"
            aria-label={item.deviceType}
            style={{ ['--icon-url' as string]: `url(${icon})` }}
          />
          <span>{item.needsRecovery ? recoveryDisplayName(item, t) : item.name}</span>
        </span>
      </td>
      <td className={styles.mono}>{installedVersion || '-'}</td>
      <td>
        {item.needsRecovery ? (
          <RecoveryStatusCell
            item={item}
            status={status}
            anyFlashing={anyFlashing}
            images={images}
            sel={sel}
            onSel={setSel}
            onRecover={onRecover}
            onChoose={onChoose}
            startedType={startedType}
            matches={matches}
            lastError={lastError}
          />
        ) : flashing ? (
          <FlashProgress status={status!} />
        ) : (
          <>
            {lastError && <div className={styles.fwFailed}>{lastError}</div>}
            {checkFailed ? (
              // The version check itself failed (offline host, CDN blip): there is
              // no version to offer, so this precedes the dev picker, which would
              // otherwise render an empty Select and a disabled Flash.
              <span className={styles.fwUpdateRow}>
                <span className={styles.fwFailed}>{t('devices.firmware.status.checkFailed')}</span>
                <Button
                  type="button"
                  tone="ghost"
                  size="sm"
                  disabled={anyFlashing}
                  loading={retrying}
                  onClick={() => { void retryCheck(); }}
                >
                  {t('devices.firmware.retryCheck')}
                </Button>
              </span>
            ) : DEV_TOOLS ? (
              <span className={styles.fwUpdateRow}>
                <Select
                  value={String(sel)}
                  onChange={v => setSel(Number(v))}
                  disabled={anyFlashing}
                  options={images.map((img, i) => ({
                    value: String(i),
                    label: `${img.version}${img.firmwareType !== item.firmwareType ? ` (${img.firmwareType})` : ''}`,
                  }))}
                />
                <Button
                  type="button"
                  tone="accent"
                  size="sm"
                  disabled={anyFlashing || !chosen}
                  onClick={() => chosen && onFlash(chosen.firmwareType, chosen.version)}
                >
                  {t('devices.firmware.flash')}
                </Button>
              </span>
            ) : item.updateAvailable && !awaitingRefresh ? (
              <span className={styles.fwUpdateRow}>
                {installedVersion ? <span className={styles.fwUpdateBadge}>{t('devices.firmware.status.updateAvailable')}</span> : null}
                <span className={styles.mono}>{item.availableVersion}</span>
                <Button
                  type="button"
                  tone="accent"
                  size="sm"
                  disabled={anyFlashing}
                  onClick={() => onFlash(item.firmwareType, item.availableVersion)}
                >
                  {t('devices.firmware.install')}
                </Button>
              </span>
            ) : installedVersion ? (
              <span className={styles.fwUpToDate}>
                {t('devices.firmware.status.upToDate')}
              </span>
            ) : (
              t('devices.firmware.status.unknown')
            )}
            {(item.recoverAgain ?? []).length > 0 && !checkFailed && (
              <Button type="button" tone="ghost" size="sm" disabled={anyFlashing} onClick={() => onChoose(item, true)}>
                {t('devices.firmware.recovery.again')}
              </Button>
            )}
          </>
        )}
      </td>
    </tr>
  );
}

interface RecoveryStatusCellProps {
  item: FirmwareStatusItem;
  status: FlashStatus | null;
  anyFlashing: boolean;
  images: FlashableImage[];
  sel: number;
  onSel: (i: number) => void;
  onRecover: FirmwareRowProps['onRecover'];
  onChoose: FirmwareRowProps['onChoose'];
  startedType: string | null;
  matches: boolean;
  lastError: string;
}

// Status cell for a device stuck in update mode; Recover opens the confirm dialog.
function RecoveryStatusCell({ item, status, anyFlashing, images, sel, onSel, onRecover, onChoose, startedType, matches, lastError }: RecoveryStatusCellProps) {
  const { t } = useTranslation();
  if (recoveryDone(item, status, startedType)) {
    return <span className={styles.fwUpToDate}>{t('devices.firmware.recovery.restored', { name: recoveryDisplayName(item, t) })}</span>;
  }
  if (status?.active && matches) return <FlashProgress status={status} />;

  const action = recoveryAction(item, DEV_TOOLS);
  const chosen = images[sel] ?? images[0];
  return (
    <>
      {lastError && <div className={styles.fwFailed}>{lastError}</div>}
      <span className={styles.fwUpdateRow}>
        <span className={styles.fwUpdateBadge}>{t('devices.firmware.recovery.needed')}</span>
        {action === 'recover' && (
          <Button type="button" tone="accent" size="sm" disabled={anyFlashing} onClick={() => onRecover(item)}>
            {t('devices.firmware.recovery.action')}
          </Button>
        )}
        {action === 'choose' && (
          <Button type="button" tone="ghost" size="sm" disabled={anyFlashing} onClick={() => onChoose(item)}>
            {t('devices.firmware.recovery.choose.action')}
          </Button>
        )}
        {action === 'checking' && <span className={styles.fwUpToDate}>{t('devices.firmware.recovery.checking')}</span>}
        {action === 'contactSupport' && <span className={styles.fwUpToDate}>{t('devices.firmware.recovery.contactSupport')}</span>}
        {action === 'pick' && (
          <>
            <Select
              value={String(sel)}
              onChange={v => onSel(Number(v))}
              disabled={anyFlashing}
              options={images.map((img, i) => ({ value: String(i), label: `${img.version} (${img.firmwareType})` }))}
            />
            <Button
              type="button"
              tone="accent"
              size="sm"
              disabled={anyFlashing || !chosen}
              onClick={() => chosen && onRecover(item, chosen)}
            >
              {t('devices.firmware.recovery.action')}
            </Button>
          </>
        )}
      </span>
    </>
  );
}

interface SpecsPanelProps {
  specs: SystemSpecs | null;
}

// Order is identity -> OS -> core silicon -> memory -> storage -> display ->
// audio -> network, which also reads as a spec sheet when copied to chat.
function specRows(specs: SystemSpecs, t: (k: string) => string) {
  return [
    { label: t('devices.specs.row.pcName'), value: specs.pcName },
    { label: t('devices.specs.row.osBuild'), value: specs.osBuild },
    { label: t('devices.specs.row.processor'), value: specs.processor },
    { label: t('devices.specs.row.motherboard'), value: specs.motherboard },
    { label: t('devices.specs.row.memory'), value: specs.memory },
    { label: t('devices.specs.row.storage'), value: specs.storage },
    { label: t('devices.specs.row.graphicsCard'), value: specs.graphicsCard },
    { label: t('devices.specs.row.monitor'), value: specs.monitor },
    { label: t('devices.specs.row.soundCard'), value: specs.soundCard },
    { label: t('devices.specs.row.networkCard'), value: specs.networkCard },
  ];
}

// Stable placeholder row count while the first fetch is in flight, so the
// tab doesn't collapse / reflow when the data arrives.
const SPEC_PLACEHOLDER_ROWS = Array.from({ length: 10 }, () => ({ label: '', value: '' }));

function SpecsPanel({ specs }: SpecsPanelProps) {
  const { t } = useTranslation();
  return (
    <SystemSpecsPanel
      rows={specs ? specRows(specs, t) : SPEC_PLACEHOLDER_ROWS}
      loading={!specs}
      copyLabel={t('devices.specs.copy')}
      copiedLabel={t('devices.specs.copied')}
    />
  );
}

interface UsbPanelProps {
  devices: UsbDeviceDetail[];
  loading: boolean;
  onRefresh: () => void;
}

function UsbPanel({ devices, loading, onRefresh }: UsbPanelProps) {
  const { t } = useTranslation();

  return (
    <>
      <div className={styles.usbToolbar}>
        <Button
          type="button"
          tone="neutral"
          size="sm"
          onClick={onRefresh}
          disabled={loading}
          loading={loading}
        >
          {loading ? t('devices.usb.refreshing') : t('devices.usb.refresh')}
        </Button>
      </div>

      {devices.length === 0 ? (
        <div className={styles.empty}>{t('devices.usb.empty')}</div>
      ) : (
        <div className={styles.usbTableWrap}>
          <table className={styles.usbTable}>
            <thead>
              <tr>
                <th>{t('devices.usb.name')}</th>
                <th>{t('devices.usb.manufacturer')}</th>
                <th>{t('devices.usb.vidPid')}</th>
                <th>{t('devices.usb.class')}</th>
                <th>{t('devices.usb.serial')}</th>
              </tr>
            </thead>
            <tbody>
              {devices.map((d, i) => (
                <tr key={`${d.vendorId}-${d.productId}-${d.serial}-${i}`}>
                  <td className={styles.usbName}>{d.name || '-'}</td>
                  <td>{d.manufacturer || '-'}</td>
                  <td className={styles.mono}>{d.vendorId}:{d.productId.replace(/^0x/, '')}</td>
                  <td>{d.class || '-'}</td>
                  <td className={styles.mono}>{d.serial || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
