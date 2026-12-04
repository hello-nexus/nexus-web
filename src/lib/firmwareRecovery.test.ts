import { describe, expect, it } from 'vitest';
import type { FirmwareStatusItem } from '../hooks/useFirmwareStatus';
import type { FlashStatus } from '../hooks/useFlashStatus';
import { findRecoveryRow, flashMatchesRecoverAgain, flashMatchesRecovery, recoveryAction, recoveryDone } from './firmwareRecovery';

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
    { firmwareType: 'smarthub', name: 'HYTE Smart Hub', version: '1.0.2' },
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
      recoveryCandidates: [{ firmwareType: 'np50', name: 'HYTE NP50', version: '2.0.5.1' }, { firmwareType: 'smarthub', name: 'HYTE Smart Hub', version: '1.0.2' }],
    });
    expect(flashMatchesRecovery(r, flash({ deviceType: 'smarthub' }))).toBe(true);
    expect(flashMatchesRecovery(r, flash({ deviceType: 'q60' }))).toBe(false);
    expect(recoveryDone(r, flash({ deviceType: 'np50' }))).toBe(true);
  });

  it('matches a recover-again flash against the app-mode row candidates', () => {
    const r = row({ needsRecovery: false, recoverAgain: [{ firmwareType: 'smarthub', name: 'HYTE Smart Hub', version: '1.0.2' }] });
    expect(flashMatchesRecoverAgain(r, flash({ deviceType: 'smarthub' }))).toBe(true);
    expect(flashMatchesRecoverAgain(r, flash({ deviceType: 'np50' }))).toBe(false);
    expect(flashMatchesRecoverAgain(row({ needsRecovery: false }), flash({ deviceType: 'smarthub' }))).toBe(false);
  });

  it('never matches an empty status device type against an unknown row', () => {
    expect(flashMatchesRecovery(row({ firmwareType: '' }), flash({ deviceType: '' }))).toBe(false);
    expect(flashMatchesRecovery(row(), null)).toBe(false);
  });

  it('reports done only for a finished successful matching flash', () => {
    expect(recoveryDone(row(), flash())).toBe(true);
    expect(recoveryDone(row(), flash({ success: false, phase: 'failed' }))).toBe(false);
    expect(recoveryDone(row(), flash({ active: true, phase: 'downloading' }))).toBe(false);
  });
});
