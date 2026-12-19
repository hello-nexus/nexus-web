import { describe, it, expect, vi, beforeEach } from 'vitest';

const postService = vi.fn().mockResolvedValue(null);
const fetchService = vi.fn().mockResolvedValue(null);
vi.mock('../../../api/service', () => ({
  postService: (...a: unknown[]) => postService(...a),
  fetchService: (...a: unknown[]) => fetchService(...a),
}));
import { executeDeckAction, isPrivilegedDeckAction, type DeckDispatchLocation } from './deckExecutor';
import type { DeckAction, DeckNexusAction } from './types';

const nexus = (action: DeckNexusAction): DeckAction => ({ type: 'nexus', action });

beforeEach(() => {
  vi.clearAllMocks();
});

describe('desktop dashboard presses', () => {
  it('run in the service executor, which holds the last clip and the device values', async () => {
    const source = nexus({ op: 'tryxSource', mode: 'gallery', item: 'a.mp4' });
    await executeDeckAction(source);
    const setting = { op: 'deviceSetting', deviceId: 'tryx', settingId: 'screen', mode: 'toggle' } as const;
    await executeDeckAction(nexus(setting));
    expect(postService.mock.calls).toEqual([
      ['/deck/nexus-action', { op: 'tryxSource', mode: 'gallery', item: 'a.mp4' }],
      ['/deck/nexus-action', setting],
    ]);
  });
});

describe('a press the service refuses', () => {
  it('ends quietly like every other failed deck press: the non-2xx answer reaches the executor as a null result', async () => {
    postService.mockResolvedValueOnce(null);
    await expect(executeDeckAction(nexus({ op: 'deviceSetting', deviceId: 'gone', settingId: 'screen', mode: 'toggle' }))).resolves.toBeUndefined();
    postService.mockResolvedValueOnce(null);
    await expect(executeDeckAction({ type: 'sequence', steps: [{ action: nexus({ op: 'tryxSource', mode: 'gallery' }) }, { action: nexus({ op: 'deviceSetting', deviceId: 'tryx', settingId: 'screen', mode: 'toggle' }) }] })).resolves.toBeUndefined();
    expect(postService).toHaveBeenCalledTimes(3);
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
  });
});
