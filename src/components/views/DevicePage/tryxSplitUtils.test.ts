import { describe, expect, it } from 'vitest';
import type { TryxSplitSnapshot } from '../../../api/tryx';
import {
  DEFAULT_SPLIT_AREA,
  isSplitClip,
  sameSplitState,
  splitBadgeSize,
  splitClipLabel,
  splitMediaForArea,
  swapSplitMediaAreas,
  swapSplitMedia,
  toggleSplitSensor,
  withSplitMedia,
  withSplitOverlay,
} from './tryxSplitUtils';

const CATALOG = ['cpu-temp', 'cpu-freq', 'cpu-usage', 'gpu-temp', 'datetime'];

const SNAP: TryxSplitSnapshot = {
  enabled: true,
  leftMedia: 'a.h264_1120x1080',
  rightMedia: 'b.h264_1120x1080',
  left: { ...DEFAULT_SPLIT_AREA, sensors: ['cpu-temp'] },
  right: { ...DEFAULT_SPLIT_AREA, sensors: ['gpu-temp'] },
  sensors: [],
  maxSensors: 3,
  fonts: [{ id: 'roboto-regular', label: 'Roboto' }],
};

describe('toggleSplitSensor', () => {
  it('adds in catalog order', () => {
    expect(toggleSplitSensor(['cpu-usage'], 'cpu-temp', CATALOG, 3)).toEqual(['cpu-temp', 'cpu-usage']);
  });
  it('removes a picked id', () => {
    expect(toggleSplitSensor(['cpu-temp', 'cpu-usage'], 'cpu-temp', CATALOG, 3)).toEqual(['cpu-usage']);
  });
  it('refuses a pick past the cap', () => {
    const full = ['cpu-temp', 'cpu-freq', 'cpu-usage'];
    expect(toggleSplitSensor(full, 'datetime', CATALOG, 3)).toEqual(full);
  });
  it('still removes at the cap', () => {
    const full = ['cpu-temp', 'cpu-freq', 'cpu-usage'];
    expect(toggleSplitSensor(full, 'cpu-freq', CATALOG, 3)).toEqual(['cpu-temp', 'cpu-usage']);
  });
});

describe('split snapshot helpers', () => {
  it('swaps clips and leaves overlays with their area', () => {
    const s = swapSplitMedia(SNAP);
    expect(s.leftMedia).toBe('b.h264_1120x1080');
    expect(s.rightMedia).toBe('a.h264_1120x1080');
    expect(s.left.sensors).toEqual(['cpu-temp']);
  });
  it('replaces one area clip', () => {
    expect(withSplitMedia(SNAP, 'right', '').rightMedia).toBe('');
    expect(withSplitMedia(SNAP, 'right', '').leftMedia).toBe('a.h264_1120x1080');
  });
  it('replaces one area overlay', () => {
    const next = withSplitOverlay(SNAP, 'left', { ...DEFAULT_SPLIT_AREA, color: 'black' });
    expect(next.left.color).toBe('black');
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
  it('ignores the catalogs but not the overlays', () => {
    expect(sameSplitState(SNAP, { ...SNAP, fonts: ['x'], sensors: [{ id: 'a', label: 'a', unit: '' }] })).toBe(true);
    expect(sameSplitState(SNAP, { ...SNAP, left: { ...SNAP.left, color: 'black' } })).toBe(false);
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
