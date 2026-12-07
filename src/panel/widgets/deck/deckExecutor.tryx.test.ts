import { describe, it, expect, vi, beforeEach } from 'vitest';

const postService = vi.fn().mockResolvedValue(null);
const fetchService = vi.fn().mockResolvedValue(null);
vi.mock('../../../api/service', () => ({
  postService: (...a: unknown[]) => postService(...a),
  fetchService: (...a: unknown[]) => fetchService(...a),
}));
const tryx = vi.hoisted(() => ({
  getTryxStatus: vi.fn(),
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

describe('deviceSetting from the desktop dashboard', () => {
  const devices = [{
    id: 'tryx', name: 'Tryx Panorama', family: 'tryx',
    fields: [
      { name: 'screen', type: 'bool', value: 'true' },
      { name: 'brightness', type: 'int', value: '40', min: 0, max: 100 },
    ],
  }];
  beforeEach(() => {
    fetchService.mockResolvedValue({ devices });
    postService.mockResolvedValue({ error: false });
  });

  it('toggle posts the inverse of the current bool to the field route', async () => {
    await executeDeckAction(nexus({ op: 'deviceSetting', deviceId: 'tryx', settingId: 'screen', mode: 'toggle' }));
    expect(postService).toHaveBeenCalledWith('/devices/settings/tryx/screen', { value: false });
  });

  it('step posts the clamped int', async () => {
    await executeDeckAction(nexus({ op: 'deviceSetting', deviceId: 'tryx', settingId: 'brightness', mode: 'step', value: 80 }));
    expect(postService).toHaveBeenCalledWith('/devices/settings/tryx/brightness', { value: 100 });
  });

  it('does nothing when the device or field is not present, or the key has none chosen', async () => {
    await executeDeckAction(nexus({ op: 'deviceSetting', deviceId: 'gone', settingId: 'screen', mode: 'toggle' }));
    await executeDeckAction(nexus({ op: 'deviceSetting', deviceId: 'tryx', settingId: 'nope', mode: 'toggle' }));
    await executeDeckAction(nexus({ op: 'deviceSetting' }));
    expect(postService).not.toHaveBeenCalled();
  });
});

describe('panel sessions', () => {
  const location: DeckDispatchLocation = { deviceId: 'dev1', widgetId: 'w', page: 0, folderPath: [], slot: 2 };

  it('both ops dispatch server-side, also nested in a sequence', async () => {
    expect(isPrivilegedDeckAction(nexus({ op: 'deviceSetting' }))).toBe(true);
    expect(isPrivilegedDeckAction(nexus({ op: 'tryxSource' }))).toBe(true);
    await executeDeckAction(nexus({ op: 'deviceSetting', deviceId: 'tryx', settingId: 'screen', mode: 'toggle' }), location);
    await executeDeckAction({ type: 'sequence', steps: [{ action: nexus({ op: 'tryxSource', mode: 'gallery' }) }] }, location);
    expect(postService.mock.calls.map(c => c[0])).toEqual(['/panel/deck/dispatch', '/panel/deck/dispatch']);
    expect(tryx.getTryxStatus).not.toHaveBeenCalled();
  });
});
