import { describe, expect, it } from 'vitest';
import type { PanelDeviceRecord } from '../../api/panel';
import { PANEL_SURFACES, type PanelSurface } from '../types';
import { buildPanelTheme } from '../theme/panelTheme';
import { themePatchFromState } from '../theme/themePatch';
import { fitToSpaceActive, panelFitToSpaceAvailable } from './fitToSpace';

const recordWith = (patch: object, surface: PanelSurface = 'lcd-round') => ({
  id: 'd', capabilities: { surface, family: 'nzxt-kraken' }, ...patch,
}) as unknown as PanelDeviceRecord;

describe('fit to space availability', () => {
  it('is offered on round single-widget glass only', () => {
    for (const surface of PANEL_SURFACES) {
      expect(panelFitToSpaceAvailable(surface)).toBe(surface === 'lcd-round');
    }
  });

  it('never applies where it is not offered, even with a stored true', () => {
    for (const surface of PANEL_SURFACES) {
      expect(fitToSpaceActive(surface, true)).toBe(surface === 'lcd-round');
    }
  });
});

describe('fit to space default', () => {
  it('is off when nothing is stored or the value is not true', () => {
    for (const stored of [undefined, null, false]) {
      for (const surface of PANEL_SURFACES) expect(fitToSpaceActive(surface, stored)).toBe(false);
    }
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
