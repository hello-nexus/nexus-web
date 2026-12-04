import { describe, expect, it } from 'vitest';
import type { FirmwareStatusItem } from '../hooks/useFirmwareStatus';
import type { FlashStatus } from '../hooks/useFlashStatus';
import {
  findRecoveryRow, flashMatchesFirmwareRow, flashMatchesRecoverAgain, flashMatchesRecovery, recoveryAction, recoveryDisplayName,
  recoveryDone, recoveryRefusalKey,
} from './firmwareRecovery';

function row(over: Partial<FirmwareStatusItem> = {}): FirmwareStatusItem {
  return {
    deviceType: 'qseries', firmwareType: 'q60', name: 'HYTE Q60', category: 'cooling',
    currentVersion: '', availableVersion: '1.2.3', updateAvailable: false, availableVersions: [], devImages: [],
    needsRecovery: true, recoveryState: 'ready', ...over,
  };
}

function flash(over: Partial<FlashStatus> = {}): FlashStatus {
  return { active: false, deviceType: 'q60', version: '1.2.3', phase: 'done', percent: 100, message: '', success: true, error: '', ...over };
}

describe('recoveryAction', () => {
  it('offers Recover for an identified device with a bundled image', () => {
    expect(recoveryAction(row(), false)).toBe('recover');
  });

  it('only checks while the service is identifying the device', () => {
    expect(recoveryAction(row({ recoveryState: 'identifying', firmwareType: '', availableVersion: '' }), true)).toBe('checking');
  });

  it('sends an unsupported device to support in a release build', () => {
    const r = row({ recoveryState: 'unsupported', firmwareType: '', availableVersion: '', devImages: [{ firmwareType: 'q60', version: '1.2.3' }] });
    expect(recoveryAction(r, false)).toBe('contactSupport');
  });

  it('lets a dev-tools build pick an image for an unsupported device', () => {
    const r = row({ recoveryState: 'unsupported', firmwareType: '', availableVersion: '', devImages: [{ firmwareType: 'q60', version: '1.2.3' }] });
    expect(recoveryAction(r, true)).toBe('pick');
  });

  it('does not offer Recover when ready but the image version is missing', () => {
    expect(recoveryAction(row({ availableVersion: '' }), false)).toBe('contactSupport');
  });
});

describe('recoveryAction, choose state', () => {
  const CANDIDATES = [
    { firmwareType: 'np50', name: 'HYTE NP50', version: '2.0.5.1' },
    { firmwareType: 'smarthub', name: 'HYTE SmartHub', version: '1.0.2' },
  ];
  const unknown = { recoveryState: 'choose' as const, firmwareType: '', availableVersion: '', recoveryCandidates: CANDIDATES };

  it('offers Choose device in release and dev-tools builds', () => {
    expect(recoveryAction(row(unknown), false)).toBe('choose');
    expect(recoveryAction(row(unknown), true)).toBe('choose');
  });

  it('falls back to support when the service sent no candidates', () => {
    expect(recoveryAction(row({ ...unknown, recoveryCandidates: [] }), false)).toBe('contactSupport');
    expect(recoveryAction(row({ ...unknown, recoveryCandidates: undefined }), false)).toBe('contactSupport');
  });
});

describe('findRecoveryRow', () => {
  it('returns the recovery row and ignores normal rows', () => {
    const normal = row({ needsRecovery: false, recoveryState: '' });
    expect(findRecoveryRow([normal, row()])).toEqual(row());
    expect(findRecoveryRow([normal])).toBeNull();
    expect(findRecoveryRow([row({ needsRecovery: undefined })])).toBeNull();
  });
});

describe('flash matching', () => {
  it('matches the identified catalog key or any dev image', () => {
    expect(flashMatchesRecovery(row(), flash())).toBe(true);
    expect(flashMatchesRecovery(row(), flash({ deviceType: 'np50' }))).toBe(false);
    const unknown = row({ firmwareType: '', devImages: [{ firmwareType: 'np50', version: '2.0.0' }] });
    expect(flashMatchesRecovery(unknown, flash({ deviceType: 'np50' }))).toBe(true);
  });

  it('matches a flash for any recovery candidate, and only those', () => {
    const r = row({
      firmwareType: '', recoveryState: 'choose',
      recoveryCandidates: [{ firmwareType: 'np50', name: 'HYTE NP50', version: '2.0.5.1' }, { firmwareType: 'smarthub', name: 'HYTE SmartHub', version: '1.0.2' }],
    });
    expect(flashMatchesRecovery(r, flash({ deviceType: 'smarthub' }))).toBe(true);
    expect(flashMatchesRecovery(r, flash({ deviceType: 'q60' }))).toBe(false);
    expect(recoveryDone(r, flash({ deviceType: 'np50' }), 'np50')).toBe(true);
  });

  it('matches a recover-again flash against the app-mode row candidates', () => {
    const r = row({ needsRecovery: false, recoverAgain: [{ firmwareType: 'smarthub', name: 'HYTE SmartHub', version: '1.0.2' }] });
    expect(flashMatchesRecoverAgain(r, flash({ deviceType: 'smarthub' }))).toBe(true);
    expect(flashMatchesRecoverAgain(r, flash({ deviceType: 'np50' }))).toBe(false);
    expect(flashMatchesRecoverAgain(row({ needsRecovery: false }), flash({ deviceType: 'smarthub' }))).toBe(false);
  });

  it('never matches an empty status device type against an unknown row', () => {
    expect(flashMatchesRecovery(row({ firmwareType: '' }), flash({ deviceType: '' }))).toBe(false);
    expect(flashMatchesRecovery(row(), null)).toBe(false);
  });

  it('reports done only for a finished successful matching flash', () => {
    expect(recoveryDone(row(), flash(), 'q60')).toBe(true);
    expect(recoveryDone(row(), flash({ success: false, phase: 'failed' }), 'q60')).toBe(false);
    expect(recoveryDone(row(), flash({ active: true, phase: 'downloading' }), 'q60')).toBe(false);
  });

  it('ignores a finished flash this recovery flow did not start', () => {
    const r = row({ firmwareType: '', recoveryState: 'choose', recoveryCandidates: [{ firmwareType: 'np50', name: 'HYTE NP50', version: '2.0.5.1' }] });
    expect(recoveryDone(r, flash({ deviceType: 'np50' }), null)).toBe(false);
    expect(recoveryDone(r, flash({ deviceType: 'np50' }), undefined)).toBe(false);
    expect(recoveryDone(r, flash({ deviceType: 'np50' }), 'smarthub')).toBe(false);
  });
});

describe('flashMatchesFirmwareRow, recover-again pin', () => {
  const origin = { rowKey: 'np50', deviceType: 'smarthub' };
  const origRow = row({ deviceType: 'np50', firmwareType: 'np50', needsRecovery: false, recoveryState: '' });
  const otherRow = row({ deviceType: 'smarthub', firmwareType: 'smarthub', needsRecovery: false, recoveryState: '' });

  it('pins the flash to the row that started it', () => {
    const st = flash({ deviceType: 'smarthub', active: true });
    expect(flashMatchesFirmwareRow(origRow, st, origin)).toBe(true);
    expect(flashMatchesFirmwareRow(otherRow, st, origin)).toBe(false);
  });

  it('keeps matching by type when no recover-again is pinned, and for other types', () => {
    expect(flashMatchesFirmwareRow(otherRow, flash({ deviceType: 'smarthub' }), null)).toBe(true);
    expect(flashMatchesFirmwareRow(otherRow, flash({ deviceType: 'smarthub' }), { rowKey: 'np50', deviceType: 'cnvs' })).toBe(true);
  });
});

describe('recoveryRefusalKey', () => {
  it('maps every known code to its own key', () => {
    for (const code of ['busy', 'notCandidate', 'versionNotLatest', 'noPick', 'notConnected', 'serialMismatch', 'serialUnknown', 'multipleBoards', 'multipleInDfu', 'alreadyInDfu', 'noImage']) {
      expect(recoveryRefusalKey(code)).toBe(`devices.firmware.recovery.reason.${code}`);
    }
  });

  it('falls back to the generic message for an unknown or missing code', () => {
    expect(recoveryRefusalKey('somethingNew')).toBe('devices.firmware.recovery.startFailed');
    expect(recoveryRefusalKey(undefined)).toBe('devices.firmware.recovery.startFailed');
    expect(recoveryRefusalKey('toString')).toBe('devices.firmware.recovery.startFailed');
  });
});

describe('recoveryDisplayName', () => {
  const t = (k: string) => `t:${k}`;
  it('localizes the unidentified fallback and keeps a real name', () => {
    expect(recoveryDisplayName(row({ deviceType: 'dfu-recovery', name: 'HYTE device' }), t)).toBe('t:devices.firmware.recovery.unknownDevice');
    expect(recoveryDisplayName(row(), t)).toBe('HYTE Q60');
  });
});
