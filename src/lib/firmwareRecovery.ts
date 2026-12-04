import type { FirmwareStatusItem } from '../hooks/useFirmwareStatus';
import type { FlashStatus } from '../hooks/useFlashStatus';

export type RecoveryAction = 'recover' | 'checking' | 'choose' | 'pick' | 'contactSupport';

/** The app-mode row that started a recover-again, and the firmware type being flashed. */
export interface RecoverAgainOrigin {
  rowKey: string;
  deviceType: string;
}

export function findRecoveryRow(items: readonly FirmwareStatusItem[]): FirmwareStatusItem | null {
  return items.find(i => i.needsRecovery) ?? null;
}

/** What the user can do with a recovery row. Only a dev-tools build may pick an image by hand. */
export function recoveryAction(item: FirmwareStatusItem, devTools: boolean): RecoveryAction {
  if (item.recoveryState === 'identifying') return 'checking';
  if (item.recoveryState === 'choose' && (item.recoveryCandidates ?? []).length > 0) return 'choose';
  if (item.recoveryState === 'ready' && item.firmwareType && item.availableVersion) return 'recover';
  if (devTools && item.devImages.length > 0) return 'pick';
  return 'contactSupport';
}

/** The global flash status belongs to this recovery row. */
export function flashMatchesRecovery(item: FirmwareStatusItem, status: FlashStatus | null): boolean {
  if (!status || !status.deviceType) return false;
  return status.deviceType === item.firmwareType
    || item.devImages.some(img => img.firmwareType === status.deviceType)
    || (item.recoveryCandidates ?? []).some(c => c.firmwareType === status.deviceType);
}

/** The global flash status belongs to a recover-again run started from this app-mode row. */
export function flashMatchesRecoverAgain(item: FirmwareStatusItem, status: FlashStatus | null): boolean {
  if (!status || !status.deviceType) return false;
  return (item.recoverAgain ?? []).some(c => c.firmwareType === status.deviceType);
}

/** Whether the global flash status belongs to this table row; a recover-again flash belongs to the row that started it and no other. */
export function flashMatchesFirmwareRow(
  item: FirmwareStatusItem,
  status: FlashStatus | null,
  origin: RecoverAgainOrigin | null,
): boolean {
  if (!status || !status.deviceType) return false;
  if (origin && status.deviceType === origin.deviceType) return origin.rowKey === item.deviceType;
  if (item.needsRecovery) return flashMatchesRecovery(item, status);
  return status.deviceType === item.firmwareType
    || item.devImages.some(img => img.firmwareType === status.deviceType)
    || flashMatchesRecoverAgain(item, status);
}

/** Done only for a flash this recovery flow started, so an earlier finished flash of the same type never reads as this row's. */
export function recoveryDone(item: FirmwareStatusItem, status: FlashStatus | null, startedType: string | null | undefined): boolean {
  return flashMatchesRecovery(item, status) && !!startedType && status!.deviceType === startedType
    && !status!.active && status!.phase === 'done' && status!.success;
}

const REASON_KEYS: Record<string, string> = {
  alreadyInDfu: 'devices.firmware.recovery.reason.alreadyInDfu',
  busy: 'devices.firmware.recovery.reason.busy',
  multipleBoards: 'devices.firmware.recovery.reason.multipleBoards',
  multipleInDfu: 'devices.firmware.recovery.reason.multipleInDfu',
  noImage: 'devices.firmware.recovery.reason.noImage',
  noPick: 'devices.firmware.recovery.reason.noPick',
  notCandidate: 'devices.firmware.recovery.reason.notCandidate',
  notConnected: 'devices.firmware.recovery.reason.notConnected',
  serialMismatch: 'devices.firmware.recovery.reason.serialMismatch',
  serialUnknown: 'devices.firmware.recovery.reason.serialUnknown',
  versionNotLatest: 'devices.firmware.recovery.reason.versionNotLatest',
};

/** Locale key for a refusal code, or the generic start-failed key for an unknown or missing one. */
export function recoveryRefusalKey(reason: string | undefined): string {
  return (reason && Object.hasOwn(REASON_KEYS, reason) ? REASON_KEYS[reason] : null) ?? 'devices.firmware.recovery.startFailed';
}

/** The service names a device it cannot identify "HYTE device" in English; show a localized label instead. */
export function recoveryDisplayName(item: FirmwareStatusItem, t: (key: string) => string): string {
  return item.deviceType === 'dfu-recovery' ? t('devices.firmware.recovery.unknownDevice') : item.name;
}
