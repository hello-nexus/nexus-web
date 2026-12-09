// Dev-only stand-in for the service's DPI stage routes, used when a dev-tools build runs against a service without them.
import type { DpiStage, DpiStagesState, DpiStagesWrite } from './openRgbDpiStages';

const DEFAULTS: DpiStage[] = [
  { dpi: 1000, color: '#00ffff' },
  { dpi: 2000, color: '#00ffff' },
  { dpi: 4000, color: '#00ffff' },
];

const LIMITS = { minDpi: 100, maxDpi: 18000, stepDpi: 1, maxStages: 6 };

const stored = new Map<string, DpiStage[]>();

function stateFor(deviceId: string): DpiStagesState {
  const custom = stored.get(deviceId);
  return {
    deviceId,
    editable: true,
    ...LIMITS,
    currentStage: 1,
    custom: custom !== undefined,
    stages: (custom ?? DEFAULTS).map(s => ({ ...s })),
    defaults: DEFAULTS.map(s => ({ ...s })),
    applied: true,
  };
}

export const mockFetch = (deviceId: string): DpiStagesState => stateFor(deviceId);

export function mockPut(deviceId: string, stages: readonly DpiStage[]): DpiStagesWrite {
  if (stages.length < 1) return { ok: false, status: 400, msg: 'at least one stage is required' };
  if (stages.length > LIMITS.maxStages) return { ok: false, status: 400, msg: `at most ${LIMITS.maxStages} stages` };
  for (let i = 0; i < stages.length; i++) {
    const s = stages[i];
    if (!Number.isInteger(s.dpi) || s.dpi < LIMITS.minDpi || s.dpi > LIMITS.maxDpi) {
      return { ok: false, status: 400, msg: `stage ${i + 1}: dpi must be ${LIMITS.minDpi}..${LIMITS.maxDpi}` };
    }
    if (!/^#[0-9a-f]{6}$/i.test(s.color)) return { ok: false, status: 400, msg: `stage ${i + 1}: color must be #rrggbb` };
  }
  stored.set(deviceId, stages.map(s => ({ dpi: s.dpi, color: s.color.toLowerCase() })));
  return { ok: true, state: stateFor(deviceId) };
}

export function mockReset(deviceId: string): DpiStagesWrite {
  stored.delete(deviceId);
  return { ok: true, state: stateFor(deviceId) };
}
