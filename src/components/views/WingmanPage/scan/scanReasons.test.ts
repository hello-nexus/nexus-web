import { describe, expect, it } from 'vitest';
import { FIXTURE_ITEMS, SCAN_NOW } from './scanFixtures';
import { reasonLines } from './scanReasons';

const t = (key: string, params?: Record<string, string | number>) => (params ? `${key} ${JSON.stringify(params)}` : key);
const item = (name: string) => FIXTURE_ITEMS.find(i => i.name === name)!;

describe('reasonLines', () => {
  it('says when an unused app was last opened and which vendor device has been absent since when', () => {
    const lines = reasonLines(item('HikCentral Lite'), t, 'en-US', SCAN_NOW);
    expect(lines).toEqual([
      'wingman.scan.reason.unused {"when":"4 months ago"}',
      'wingman.scan.reason.hardwareAbsent {"vendor":"Hikvision","when":"March 2026"}',
    ]);
  });

  it('names the vendor Nexus already controls, or says it generally', () => {
    expect(reasonLines(item('NZXT CAM'), t, 'en-US', SCAN_NOW)).toEqual(['wingman.scan.reason.nexusReplaces {"vendor":"NZXT"}']);
    const general = { ...item('NZXT CAM'), nexusReplaces: true, hardwareLink: null };
    expect(reasonLines(general, t, 'en-US', SCAN_NOW)).toEqual(['wingman.scan.reason.nexusReplacesGeneric']);
  });

  it('handles an app with no recorded last use and a device that was never seen', () => {
    const never = { ...item('HikCentral Lite'), lastUsedUtcMs: null, hardwareLink: { vendor: 'Hikvision', present: false } };
    expect(reasonLines(never, t, 'en-US', SCAN_NOW)).toEqual(['wingman.scan.reason.unusedNoDate', 'wingman.scan.reason.hardwareNever {"vendor":"Hikvision"}']);
  });

  it('turns flag codes into the existing flag lines and drops a code it does not know', () => {
    const coded = { ...item('HikCentral Lite'), recommended: { action: 'uninstall' as const, reasons: ['bloat', 'missing-file', 'future-code'] } };
    expect(reasonLines(coded, t, 'en-US', SCAN_NOW)).toEqual(['wingman.scan.flag.bloat', 'wingman.scan.flag.missingFile']);
  });

  it('says nothing about a device that is present, and nothing for an item without a recommendation', () => {
    const present = { ...item('HikCentral Lite'), hardwareLink: { vendor: 'Hikvision', present: true } };
    expect(reasonLines(present, t, 'en-US', SCAN_NOW)).toEqual(['wingman.scan.reason.unused {"when":"4 months ago"}']);
    expect(reasonLines(item('RustDesk'), t, 'en-US', SCAN_NOW)).toEqual([]);
  });
});
