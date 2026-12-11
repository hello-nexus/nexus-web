import { describe, expect, it } from 'vitest';
import type { PanelDeviceRecord } from '../../api/panel';
import { PANEL_SURFACES, isSingleWidgetSurface, type PanelSurface } from '../types';
import { buildPanelTheme } from '../theme/panelTheme';
import { themePatchFromState } from '../theme/themePatch';
import { ROUND_TILE_FIT, fitToSpaceActive, fitToSpaceGrowth, panelFitToSpaceAvailable, tileFitShare } from './fitToSpace';

const SINGLE: PanelSurface[] = ['q60', 'lcd-round', 'lcd-square', 'lcd-wide'];
const GRIDS: PanelSurface[] = ['y70', 'phone', 'desktop', 'monitor'];

const recordWith = (patch: object, surface: PanelSurface = 'lcd-round') => ({
  id: 'd', capabilities: { surface, family: 'nzxt-kraken' }, ...patch,
}) as unknown as PanelDeviceRecord;

describe('fit to space availability', () => {
  it('is offered on exactly the single-widget surfaces', () => {
    for (const surface of PANEL_SURFACES) {
      expect(panelFitToSpaceAvailable(surface)).toBe(isSingleWidgetSurface(surface));
    }
    expect(SINGLE.every(panelFitToSpaceAvailable)).toBe(true);
    expect(GRIDS.some(panelFitToSpaceAvailable)).toBe(false);
  });

  it('never applies where it is not offered, even with a stored true', () => {
    for (const surface of GRIDS) expect(fitToSpaceActive(surface, true)).toBe(false);
    for (const surface of SINGLE) expect(fitToSpaceActive(surface, true)).toBe(true);
  });
});

describe('fit to space default', () => {
  it('is off when nothing is stored or the value is not true', () => {
    for (const stored of [undefined, null, false]) {
      for (const surface of PANEL_SURFACES) expect(fitToSpaceActive(surface, stored)).toBe(false);
    }
  });

  it('changes nothing while off', () => {
    for (const surface of PANEL_SURFACES) expect(fitToSpaceGrowth(surface, false)).toBe(1);
  });

  it('reads as off from a record without the field and round-trips through the theme patch', () => {
    const fresh = buildPanelTheme(null, recordWith({}));
    expect(fresh.fitToSpace).toBe(false);
    const on = buildPanelTheme(null, recordWith({ fitToSpace: true }));
    expect(on.fitToSpace).toBe(true);
    expect(themePatchFromState(on).fitToSpace).toBe(true);
    expect(themePatchFromState(fresh).fitToSpace).toBe(false);
  });
});

describe('fit to space scale', () => {
  it('grows a round tile from its inset share to the whole diameter, as one factor', () => {
    expect(tileFitShare('lcd-round', false)).toBe(ROUND_TILE_FIT);
    expect(tileFitShare('lcd-round', true)).toBe(1);
    expect(fitToSpaceGrowth('lcd-round', true)).toBeCloseTo(1 / ROUND_TILE_FIT, 10);
  });

  it('leaves a rectangular tile, which already reaches the display sides, as it is', () => {
    for (const surface of ['q60', 'lcd-square', 'lcd-wide'] as const) {
      expect(tileFitShare(surface, true)).toBe(1);
      expect(fitToSpaceGrowth(surface, true)).toBe(1);
    }
  });
});
