import { describe, expect, it } from 'vitest';
import { presetResultFromStatus, withLabels, type PerfOverlayState } from './perfOverlay';

const item = (label: string | null | undefined) => ({ id: 'a', metric: 'fps', show: 'number' as const, color: null, label: label as string });
const state = (items: ReturnType<typeof item>[]): PerfOverlayState => ({
  items, presets: [{ id: 'fps', builtIn: true, name: null, config: { items } }],
} as unknown as PerfOverlayState);

describe('withLabels', () => {
  it('carries an empty string for a null or missing label, in the items and in each preset', () => {
    const out = withLabels(state([item(null), item(undefined), item('FPS')]))!;
    expect(out.items.map(i => i.label)).toEqual(['', '', 'FPS']);
    expect(out.presets[0]!.config.items.map(i => i.label)).toEqual(['', '', 'FPS']);
  });

  it('passes a null state through', () => {
    expect(withLabels(null)).toBeNull();
  });
});

describe('presetResultFromStatus', () => {
  const body = { error: false } as PerfOverlayState;
  it('maps a refused reset (409), a bad name (400) and a missing preset (404) apart from success', () => {
    expect(presetResultFromStatus(200, body).kind).toBe('ok');
    expect(presetResultFromStatus(409, null).kind).toBe('cap');
    expect(presetResultFromStatus(400, null).kind).toBe('badName');
    expect(presetResultFromStatus(404, null).kind).toBe('gone');
    expect(presetResultFromStatus(0, null).kind).toBe('failed');
  });
});
