import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { canonicalPanelRecord, type PanelDeviceRecord } from '../api/panel';
import { SIMULATED_SCREEN_CATALOG } from '../lib/simulatedScreenCatalog';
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

  it('keeps lcd-round surfaces on the 2x2round tile and 0.85 round fit', () => {
    expect(singleWidgetSurfaceSize('lcd-round')).toBe('2x2round');
    expect(surfaceDisplayShape('lcd-round')).toBe('round');
    const tokens = readFileSync(resolve(process.cwd(), 'src/panel/styles/tokens.scss'), 'utf8');
    expect(tokens).toMatch(/--panel-round-fit:\s*0\.85;/);
    expect(tokens).not.toContain('data-fit-to-space');
  });

  it('leaves every round simulator entry unchanged and moves only kraken-2023 to lcd-square', () => {
    const byId = new Map(SIMULATED_SCREEN_CATALOG.map(entry => [entry.id, entry]));

    expect(byId.get('kraken-2023')).toMatchObject({
      surface: 'lcd-square',
      family: NZXT_KRAKEN_FAMILY,
      width: 240,
      height: 240,
      dpi: 240,
    });

    const roundKrakens: Array<[string, number, number]> = [
      ['kraken', 640, 640],
      ['kraken-plus-v2', 240, 240],
      ['kraken-elite-2023', 640, 640],
      ['kraken-z3', 320, 320],
    ];
    for (const [id, width, height] of roundKrakens) {
      expect(byId.get(id)).toMatchObject({
        surface: 'lcd-round',
        family: NZXT_KRAKEN_FAMILY,
        width,
        height,
        dpi: 240,
      });
    }

    const otherRoundEntries = [
      'lianli-hydroshift2-lcd-c',
      'lianli-tl-lcd',
      'lianli-wireless-lcd',
      'lianli-tl-lcd-flex',
      'lianli-sl-inf-lcd-flex',
      'corsair-link-lcd',
      'corsair-xc7-lcd',
      'idcooling-fx-lcd',
    ];
    for (const id of otherRoundEntries) {
      expect(byId.get(id)?.surface).toBe('lcd-round');
    }
  });
});
