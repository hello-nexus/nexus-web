import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ACTOR_HEADER, markRepInput, startAttribution } from '../../../app/cobrowse/attribution';
import type { DeckInstance, DeckPresetFull } from '../../../api/deck';
import { AUTO_SAVE_DEBOUNCE_MS } from './deckLayout';

const updateDeckPresetMock = vi.fn();
const getDeckPresetMock = vi.fn();
vi.mock('../../../api/deck', () => ({
  getDeckInstance: () => Promise.resolve({ mode: 'custom', activePresetId: 'p1' } satisfies DeckInstance),
  updateDeckInstance: vi.fn(),
  getDeckPresets: () => Promise.resolve([{ id: 'p1', name: 'Streaming', cols: 3, rows: 2, pageCount: 1 }]),
  getDeckPreset: (id: string) => getDeckPresetMock(id),
  createDeckPreset: vi.fn(),
  updateDeckPreset: (...args: unknown[]) => updateDeckPresetMock(...args),
  deleteDeckPreset: vi.fn(),
}));
vi.mock('../../../hooks/useMultiplexSocket', () => ({ useTopicCallback: () => {}, useMultiplex: () => ({ connected: true }) }));

import { useDeckInstance } from './useDeckInstance';

const PRESET: DeckPresetFull = { id: 'p1', name: 'Streaming', cols: 3, rows: 2, pageCount: 1, deck: { pages: [{ slots: [] }] } };

describe('useDeckInstance saves during a support session', () => {
  let stop: () => void;
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    getDeckPresetMock.mockResolvedValue(PRESET);
    updateDeckPresetMock.mockImplementation((_id: string, _patch: unknown, headers?: Record<string, string>) =>
      Promise.resolve(headers?.[ACTOR_HEADER] === 'rep' ? null : PRESET));
    stop = startAttribution();
  });
  afterEach(() => { stop(); vi.useRealTimers(); vi.clearAllMocks(); });

  it('reloads the stored preset when the service refuses a rep edit, also after the session ended', async () => {
    const { result } = renderHook(() => useDeckInstance('streamdeck:SN1', 'physical', { cols: 3, rows: 2 }));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(getDeckPresetMock).toHaveBeenCalledTimes(1);

    markRepInput();
    act(() => result.current.target!.updateSlot(0, [], 0, { label: 'rep' }));
    expect(result.current.preset?.deck.pages[0].slots[0]).toEqual({ label: 'rep' });
    stop();
    await act(async () => { await vi.advanceTimersByTimeAsync(AUTO_SAVE_DEBOUNCE_MS); });

    expect(updateDeckPresetMock.mock.calls[0][2]).toEqual({ [ACTOR_HEADER]: 'rep' });
    await waitFor(() => expect(getDeckPresetMock).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(result.current.preset?.deck.pages[0].slots).toEqual([]));
  });
});
