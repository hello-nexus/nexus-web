import { describe, expect, it } from 'vitest';
import { canonicalPanelRecord, type PanelDeviceRecord } from '../api/panel';
import {
  NZXT_KRAKEN_FAMILY,
  normalizePanelWidgetSizeForSurface,
  singleWidgetSurfaceSize,
  surfaceDisplayShape,
  surfaceSupportsMountOrientation,
} from './types';

// The 2023 Kraken (USB 300E) reports square glass; the other Krakens keep the legacy surface the web reads as round.
describe('NZXT Kraken (2023) as square glass', () => {
  const record = (surface: string) => ({
    id: 'k', displayName: 'Kraken', capabilities: { surface, family: NZXT_KRAKEN_FAMILY, cssWidth: 240, cssHeight: 240 },
  }) as unknown as PanelDeviceRecord;

  it('keeps the surface the service stamps, with no circle', () => {
    const square = canonicalPanelRecord(record('lcd-square'));
    expect(square.capabilities?.surface).toBe('lcd-square');
    expect(surfaceDisplayShape('lcd-square')).toBe('rect');
    expect(singleWidgetSurfaceSize('lcd-square')).toBe('2x2');
  });

  it('still reads the other Krakens as round glass', () => {
    const legacy = canonicalPanelRecord(record('kraken'));
    expect(legacy.capabilities?.surface).toBe('lcd-round');
    expect(legacy.capabilities?.dpi).toBe(240);
    expect(surfaceDisplayShape('lcd-round')).toBe('round');
  });

  it('snaps a widget stored on the round tile to the square one, keeping its type', () => {
    expect(normalizePanelWidgetSizeForSurface('2x2round', 'lcd-square')).toBe('2x2');
  });

  it('snaps a stored tile to the display shape both ways, so a profile from the other shape applies cleanly', () => {
    expect(normalizePanelWidgetSizeForSurface('2x2', 'lcd-round')).toBe('2x2round');
    expect(normalizePanelWidgetSizeForSurface('2x2round', 'lcd-square')).toBe('2x2');
  });

  it('takes no mount orientation, as every Kraken', () => {
    expect(surfaceSupportsMountOrientation('lcd-square', NZXT_KRAKEN_FAMILY)).toBe(false);
  });
});
