import { describe, expect, it } from 'vitest';
import type { TryxOverlay, TryxSplitSnapshot } from '../../../api/tryx';
import {
  DEFAULT_SPLIT_AREA,
  isSplitClip,
  sameSplitState,
  splitBadgeSize,
  splitClipLabel,
  splitMediaForArea,
  swapSplitMediaAreas,
  swapSplitMedia,
  splitAreaValue,
  splitValueOverlay,
  withSplitMedia,
  withSplitOverlay,
} from './tryxSplitUtils';

const overlay = (x: number, extra: Partial<TryxOverlay> = {}): TryxOverlay => ({
  items: [{ sensorId: 'cpu-temp', device: 'cpu', label: 'CPU Package', x, y: 0.5 }],
  font: 'roboto-regular', size: 100, color: '#ffffff', align: 'left', docked: false, ...extra,
});

const SNAP: TryxSplitSnapshot = {
  enabled: true,
  leftMedia: 'a.h264_1120x1080',
  rightMedia: 'b.h264_1120x1080',
  left: { ...DEFAULT_SPLIT_AREA, overlay: overlay(0.1) },
  right: { ...DEFAULT_SPLIT_AREA, overlay: overlay(0.9) },
};

describe('split snapshot helpers', () => {
  it('swaps clips and leaves overlays with their area', () => {
    const s = swapSplitMedia(SNAP);
    expect(s.leftMedia).toBe('b.h264_1120x1080');
    expect(s.rightMedia).toBe('a.h264_1120x1080');
    expect(s.left.overlay?.items[0].x).toBe(0.1);
  });
  it('replaces one area clip', () => {
    expect(withSplitMedia(SNAP, 'right', '').rightMedia).toBe('');
    expect(withSplitMedia(SNAP, 'right', '').leftMedia).toBe('a.h264_1120x1080');
  });
  it('replaces one area overlay', () => {
    const next = withSplitOverlay(SNAP, 'left', { ...DEFAULT_SPLIT_AREA, cpuBadge: true });
    expect(next.left.cpuBadge).toBe(true);
    expect(next.right).toBe(SNAP.right);
  });
});

describe('clips', () => {
  it('recognizes split clips by suffix', () => {
    expect(isSplitClip('x.png.h264_1120x1080')).toBe(true);
    expect(isSplitClip('x.mp4.h264_2240x1080')).toBe(false);
  });
});

describe('sameSplitState', () => {
  it('compares the overlay payload by value, with a tolerance on positions', () => {
    expect(sameSplitState(SNAP, { ...SNAP, left: { ...SNAP.left, overlay: overlay(0.1004) } })).toBe(true);
    expect(sameSplitState(SNAP, { ...SNAP, left: { ...SNAP.left, overlay: overlay(0.2) } })).toBe(false);
    expect(sameSplitState(SNAP, { ...SNAP, left: { ...SNAP.left, overlay: overlay(0.1, { color: '#000000' }) } })).toBe(false);
    expect(sameSplitState(SNAP, { ...SNAP, left: { ...SNAP.left, cpuBadge: true } })).toBe(false);
    expect(sameSplitState(SNAP, { ...SNAP, enabled: false })).toBe(false);
  });

  it('treats an absent badgeSize as normal but a changed one as different', () => {
    expect(sameSplitState(SNAP, { ...SNAP, left: { ...SNAP.left, badgeSize: 'normal' } })).toBe(true);
    expect(sameSplitState(SNAP, { ...SNAP, left: { ...SNAP.left, badgeSize: 'large' } })).toBe(false);
  });
});

describe('splitBadgeSize', () => {
  it('defaults an absent or unknown size to normal', () => {
    expect(splitBadgeSize(SNAP.left)).toBe('normal');
    expect(splitBadgeSize({ ...SNAP.left, badgeSize: 'huge' as never })).toBe('normal');
    expect(splitBadgeSize({ ...SNAP.left, badgeSize: 'large' })).toBe('large');
  });
});

describe('splitMediaForArea', () => {
  const item = (name: string, area?: 'left' | 'right' | null) => ({ name, durationSec: 1, area });
  it('keeps an area\'s own and untagged clips', () => {
    const items = [item('a', 'left'), item('b', 'right'), item('c'), item('d', null)];
    expect(splitMediaForArea(items, 'left').map(m => m.name)).toEqual(['a', 'c', 'd']);
    expect(splitMediaForArea(items, 'right').map(m => m.name)).toEqual(['b', 'c', 'd']);
  });
  it('lists every clip in both areas when the service sends no tags', () => {
    const items = [item('a'), item('b')];
    expect(splitMediaForArea(items, 'left')).toHaveLength(2);
    expect(splitMediaForArea(items, 'right')).toHaveLength(2);
  });
});

describe('sameSplitState slideshow', () => {
  const show = { enabled: true, intervalSec: 10, shuffle: false, finishVideos: true };
  const withShow = (s: object) => ({ ...SNAP, left: { ...SNAP.left, slideshow: { ...show, ...s } } });
  it('ignores the status-only paused flag but not the settings', () => {
    expect(sameSplitState(withShow({ paused: true }), withShow({ paused: false }))).toBe(true);
    expect(sameSplitState(withShow({}), withShow({ shuffle: true }))).toBe(false);
  });
});

describe('swapSplitMediaAreas', () => {
  it('exchanges left and right tags and leaves untagged clips alone', () => {
    const items = [
      { name: 'a', durationSec: 1, area: 'left' as const },
      { name: 'b', durationSec: 1, area: 'right' as const },
      { name: 'c', durationSec: 1 },
    ];
    expect(swapSplitMediaAreas(items).map(m => m.area)).toEqual(['right', 'left', undefined]);
  });
});

describe('splitClipLabel', () => {
  const item = (name: string, label?: string) => ({ name, label, durationSec: 1 });
  it('drops the encode suffix and the source extension', () => {
    expect(splitClipLabel(item('531.png.h264_1120x1080'))).toBe('531');
    expect(splitClipLabel(item('273.mp4.h264_1120x1080'))).toBe('273');
    expect(splitClipLabel(item('594.PNG'))).toBe('594');
  });
  it('keeps a human label and a name with no extension', () => {
    expect(splitClipLabel(item('a.h264_1120x1080', 'Sunset'))).toBe('Sunset');
    expect(splitClipLabel(item('my clip.h264_1120x1080'))).toBe('my clip');
  });
});

describe('split area overlay value', () => {
  const none = { quick: [], cpu: [], gpu: [], memory: [], motherboard: [], storage: [], network: [], fps: [], clock: [] };
  it('round-trips an area overlay through the editable value', () => {
    const value = splitAreaValue(SNAP.left, none);
    expect(value.items[0].enabled).toBe(true);
    expect(value.docked).toBe(false);
    expect(splitValueOverlay(SNAP.left, value).overlay).toEqual(overlay(0.1));
  });
  it('gives an area with no overlay the default value and keeps its badges on an edit', () => {
    const area = { ...DEFAULT_SPLIT_AREA, cpuBadge: true };
    const value = splitAreaValue(area, none);
    expect(value.items.filter(i => i.enabled)).toHaveLength(1);
    expect(splitValueOverlay(area, value).cpuBadge).toBe(true);
  });
});
