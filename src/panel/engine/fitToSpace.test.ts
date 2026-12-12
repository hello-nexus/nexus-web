import fs from 'node:fs';
import path from 'node:path';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PanelDeviceRecord } from '../../api/panel';
import { PANEL_SURFACES, type PanelSurface } from '../types';
import { buildPanelTheme, usePanelTheme } from '../theme/panelTheme';
import { themePatchFromState } from '../theme/themePatch';
import { fitToSpaceActive, panelFitToSpaceAvailable } from './fitToSpace';

const patchPanelDeviceMock = vi.fn(async () => null);

vi.mock('../../api/panel', async importOriginal => ({
  ...await importOriginal<typeof import('../../api/panel')>(),
  patchPanelDevice: (...args: unknown[]) => patchPanelDeviceMock(...args),
}));

vi.mock('./panelSync', () => ({
  broadcastLayoutChanged: vi.fn(),
  onLayoutChanged: () => () => {},
}));

vi.mock('../../hooks/useMultiplexSocket', () => ({
  useMultiplex: () => null,
  useTopic: () => null,
  useTopicCallback: () => {},
}));

vi.mock('../../hooks/useAnimateTemplates', () => ({
  useAnimateTemplates: () => ({ templates: {}, saveTemplates: vi.fn() }),
}));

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

  it('patches only the targeted device id when toggled', async () => {
    patchPanelDeviceMock.mockClear();
    const recordA = recordWith({ id: 'round-device-a' }, 'lcd-round');
    const recordB = recordWith({ id: 'round-device-b' }, 'lcd-round');
    const stateA = { record: recordA, loaded: true, refresh: vi.fn(), setLocalRecord: vi.fn() };
    const stateB = { record: recordB, loaded: true, refresh: vi.fn(), setLocalRecord: vi.fn() };

    const hookA = renderHook(() => usePanelTheme(stateA as never, 'round-device-a', false, true));
    const hookB = renderHook(() => usePanelTheme(stateB as never, 'round-device-b', false, true));

    await act(async () => {
      hookA.result.current.commitFitToSpace(true);
    });

    expect(patchPanelDeviceMock).toHaveBeenCalledTimes(1);
    expect(patchPanelDeviceMock).toHaveBeenCalledWith('round-device-a', { fitToSpace: true });
    expect(hookA.result.current.theme.fitToSpace).toBe(true);
    expect(hookB.result.current.theme.fitToSpace).toBe(false);
  });
});

describe('fit to space round clipping exclusions', () => {
  const readPanelFile = (rel: string) => fs.readFileSync(path.resolve(__dirname, '..', rel), 'utf8');

  it('cancels fit-to-space growth back to 0.85 for multi-slot Monitoring and corner-clipping designs', () => {
    const cancelRe = /:global\(\.panel-root\[data-fit-to-space='true'\]\s+\.panel-card\[data-size='2x2round'\]\)[^{]+\{[^}]*scale\(calc\(0\.85\s*\/\s*var\(--panel-round-fit,\s*0\.85\)\)\)/s;
    for (const rel of [
      'widgets/monitoring/MonitoringWidget.module.scss',
      'widgets/monitoring/MicroMonitoringWidget.module.scss',
      'widgets/monitoring/gauges/CaterpillarGauge.module.scss',
      'widgets/monitoring/gauges/DotGridGauge.module.scss',
      'widgets/clock/designs/SplitFlapClock.module.scss',
      'widgets/media/MediaWidget.module.scss',
    ]) {
      expect(readPanelFile(rel), rel).toMatch(cancelRe);
    }
    expect(readPanelFile('widgets/clock/designs/AbstractClock.module.scss')).toMatch(
      /:global\(\.panel-root\[data-fit-to-space='true'\]\s+\.panel-card\[data-size='2x2round'\]\)[^{]+\{[^}]*padding-bottom:/s,
    );
  });

  it('marks MonitoringWidget root with multiSlot only when count > 1', () => {
    const tsx = readPanelFile('widgets/monitoring/MonitoringWidget.tsx');
    expect(tsx).toMatch(/count\s*>\s*1\s*\?\s*`\s*\$\{styles\.multiSlot\}`\s*:\s*''/);
  });
});
