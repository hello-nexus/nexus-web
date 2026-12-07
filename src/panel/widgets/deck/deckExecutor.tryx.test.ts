import { describe, it, expect, vi, beforeEach } from 'vitest';

const postService = vi.fn().mockResolvedValue(null);
vi.mock('../../../api/service', () => ({
  postService: (...a: unknown[]) => postService(...a),
  fetchService: vi.fn().mockResolvedValue(null),
}));
const tryx = vi.hoisted(() => ({
  getTryxStatus: vi.fn(),
  setTryxEnabled: vi.fn().mockResolvedValue(true),
  getTryxMedia: vi.fn(),
  selectTryxMedia: vi.fn().mockResolvedValue(true),
  getTryxPresets: vi.fn(),
  setTryxPreset: vi.fn().mockResolvedValue(true),
}));
vi.mock('../../../api/tryx', () => tryx);

import { executeDeckAction, isPrivilegedDeckAction, type DeckDispatchLocation } from './deckExecutor';
import type { DeckAction, DeckNexusAction } from './types';

const nexus = (action: DeckNexusAction): DeckAction => ({ type: 'nexus', action });

function status(over: { connected?: boolean; screenEnabled?: boolean; currentMedia?: string; custom?: boolean } = {}) {
  return {
    connected: over.connected ?? true,
    state: { screenEnabled: over.screenEnabled ?? true, currentMedia: over.currentMedia ?? '', currentMediaIsCustom: over.custom ?? false },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  tryx.getTryxStatus.mockResolvedValue(status());
  tryx.getTryxMedia.mockResolvedValue([{ name: 'a.mp4' }, { name: 'b.mp4' }]);
  tryx.getTryxPresets.mockResolvedValue([{ id: 'default_01', name: 'One' }, { id: 'default_02', name: 'Two' }]);
});

describe('tryxScreen', () => {
  it('on and off set the screen regardless of its state', async () => {
    await executeDeckAction(nexus({ op: 'tryxScreen', mode: 'on' }));
    await executeDeckAction(nexus({ op: 'tryxScreen', mode: 'off' }));
    expect(tryx.setTryxEnabled.mock.calls).toEqual([[true], [false]]);
  });

  it('toggle flips the reported state, and is the default', async () => {
    await executeDeckAction(nexus({ op: 'tryxScreen', mode: 'toggle' }));
    await executeDeckAction(nexus({ op: 'tryxScreen' }));
    expect(tryx.setTryxEnabled.mock.calls).toEqual([[false], [false]]);
  });

  it('does nothing when no Panorama is connected', async () => {
    tryx.getTryxStatus.mockResolvedValue(status({ connected: false }));
    await executeDeckAction(nexus({ op: 'tryxScreen', mode: 'on' }));
    tryx.getTryxStatus.mockResolvedValue(null);
    await executeDeckAction(nexus({ op: 'tryxScreen', mode: 'on' }));
    expect(tryx.setTryxEnabled).not.toHaveBeenCalled();
  });
});

describe('tryxSource', () => {
  it('gallery picks the named clip, else the playing one, else the first', async () => {
    await executeDeckAction(nexus({ op: 'tryxSource', mode: 'gallery', item: 'b.mp4' }));
    tryx.getTryxStatus.mockResolvedValue(status({ custom: true, currentMedia: 'b.mp4' }));
    await executeDeckAction(nexus({ op: 'tryxSource', mode: 'gallery' }));
    tryx.getTryxStatus.mockResolvedValue(status());
    await executeDeckAction(nexus({ op: 'tryxSource', mode: 'gallery', item: 'gone.mp4' }));
    expect(tryx.selectTryxMedia.mock.calls).toEqual([['b.mp4'], ['b.mp4'], ['a.mp4']]);
  });

  it('presets picks the named preset, else the one on screen, else the first', async () => {
    await executeDeckAction(nexus({ op: 'tryxSource', mode: 'presets', item: 'default_02' }));
    tryx.getTryxStatus.mockResolvedValue(status({ currentMedia: 'default_02.mp4.h264_2240x1080' }));
    await executeDeckAction(nexus({ op: 'tryxSource', mode: 'presets' }));
    tryx.getTryxStatus.mockResolvedValue(status());
    await executeDeckAction(nexus({ op: 'tryxSource', mode: 'presets' }));
    expect(tryx.setTryxPreset.mock.calls).toEqual([['default_02'], ['default_02'], ['default_01']]);
  });

  it('toggle goes to presets while a clip plays and to the gallery otherwise', async () => {
    tryx.getTryxStatus.mockResolvedValue(status({ custom: true, currentMedia: 'a.mp4' }));
    await executeDeckAction(nexus({ op: 'tryxSource', mode: 'toggle' }));
    expect(tryx.setTryxPreset).toHaveBeenCalledWith('default_01');
    tryx.getTryxStatus.mockResolvedValue(status());
    await executeDeckAction(nexus({ op: 'tryxSource', mode: 'toggle' }));
    expect(tryx.selectTryxMedia).toHaveBeenCalledWith('a.mp4');
  });

  it('an empty library is a no-op', async () => {
    tryx.getTryxMedia.mockResolvedValue([]);
    tryx.getTryxPresets.mockResolvedValue([]);
    await executeDeckAction(nexus({ op: 'tryxSource', mode: 'gallery' }));
    await executeDeckAction(nexus({ op: 'tryxSource', mode: 'presets' }));
    expect(tryx.selectTryxMedia).not.toHaveBeenCalled();
    expect(tryx.setTryxPreset).not.toHaveBeenCalled();
  });

  it('does nothing when no Panorama is connected', async () => {
    tryx.getTryxStatus.mockResolvedValue(status({ connected: false }));
    await executeDeckAction(nexus({ op: 'tryxSource', mode: 'gallery' }));
    expect(tryx.getTryxMedia).not.toHaveBeenCalled();
  });
});

describe('panel sessions', () => {
  const location: DeckDispatchLocation = { deviceId: 'dev1', widgetId: 'w', page: 0, folderPath: [], slot: 2 };

  it('both ops dispatch server-side, also nested in a sequence', async () => {
    expect(isPrivilegedDeckAction(nexus({ op: 'tryxScreen' }))).toBe(true);
    expect(isPrivilegedDeckAction(nexus({ op: 'tryxSource' }))).toBe(true);
    await executeDeckAction(nexus({ op: 'tryxScreen', mode: 'off' }), location);
    await executeDeckAction({ type: 'sequence', steps: [{ action: nexus({ op: 'tryxSource', mode: 'gallery' }) }] }, location);
    expect(postService.mock.calls.map(c => c[0])).toEqual(['/panel/deck/dispatch', '/panel/deck/dispatch']);
    expect(tryx.getTryxStatus).not.toHaveBeenCalled();
  });
});
