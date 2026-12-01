import { describe, expect, it } from 'vitest';
import type { TryxSplitSnapshot } from '../../../api/tryx';
import {
  DEFAULT_SPLIT_AREA,
  humanizeFontId,
  isSplitClip,
  sameSplitState,
  splitFontLabelKey,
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
  fonts: ['roboto-regular'],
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

describe('fonts and clips', () => {
  it('maps a known font to its label key and an unknown one to null', () => {
    expect(splitFontLabelKey('roboto-regular')).toBe('devices.tryx.fontRegular');
    expect(splitFontLabelKey('BitcountSingle-Regular')).toBeNull();
  });
  it('humanizes a font id', () => {
    expect(humanizeFontId('BitcountSingle-Regular')).toBe('Bitcount Single Regular');
  });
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
});
