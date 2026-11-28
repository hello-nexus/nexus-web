import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DeckInstance, DeckPresetFull } from '../../api/deck';
import { useDeckInstance } from '../widgets/deck/useDeckInstance';
import { createHistoryStore, useEditHistory } from './editHistory';

// The page history around a settings pane that holds a Deck editor: the key goes to the Deck only while a Deck is
// being edited, and to the page otherwise (a pane of any other widget calls useDeckInstance with no instance).

vi.mock('../../api/deck', () => ({
  getDeckInstance: vi.fn(async () => ({ mode: 'custom', activePresetId: 'p1' } satisfies DeckInstance)),
  updateDeckInstance: vi.fn(async () => ({ mode: 'custom', activePresetId: 'p1' })),
  getDeckPresets: vi.fn(async () => [{ id: 'p1', name: 'Streaming', cols: 3, rows: 2, pageCount: 1 }]),
  getDeckPreset: vi.fn(async () => ({ id: 'p1', name: 'Streaming', cols: 3, rows: 2, pageCount: 1, deck: { pages: [{ slots: [] }] } } satisfies DeckPresetFull)),
  createDeckPreset: vi.fn(),
  updateDeckPreset: vi.fn(async () => null),
  deleteDeckPreset: vi.fn(),
}));
vi.mock('../../hooks/useMultiplexSocket', () => ({
  useTopicCallback: () => {},
  useMultiplex: () => ({ connected: true }),
}));
vi.mock('../../lib/platform', () => ({ isApplePlatform: () => false }));

const GRID = { cols: 3, rows: 2 };

function mount(deckInstanceId: string | null) {
  const page = { value: 1 };
  const hook = renderHook(() => ({
    history: useEditHistory<{ v: number }>({
      store: createHistoryStore<{ v: number }>(),
      enabled: true,
      counterpart: () => ({ v: page.value }),
      apply: entry => { page.value = entry.v; },
    }),
    // The call sites' own arguments: editing is always true; the instance id is null unless a Deck is the widget.
    deck: useDeckInstance(deckInstanceId, 'widget', GRID, true),
  }));
  act(() => { hook.result.current.history.record({ v: 0 }); page.value = 1; });
  return { page, hook };
}

const press = (init: KeyboardEventInit = {}) => act(() => {
  document.body.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyZ', ctrlKey: true, bubbles: true, cancelable: true, ...init }));
});

beforeEach(() => { vi.clearAllMocks(); });

describe('page history around a Deck editor', () => {
  it('undoes the page with a settings pane of another widget open (no Deck instance)', () => {
    const t = mount(null);
    press();
    expect(t.page.value).toBe(0);
    press({ shiftKey: true });
    expect(t.page.value).toBe(1);
  });

  it('undoes only the Deck while one is being edited, and the page after that is closed', async () => {
    const t = mount('widget:w1');
    await waitFor(() => expect(t.hook.result.current.deck.loaded).toBe(true));
    act(() => t.hook.result.current.deck.target!.updateSlot(0, [], 0, { label: 'a' }));
    expect(t.hook.result.current.deck.canUndo).toBe(true);
    press();
    expect(t.hook.result.current.deck.canUndo).toBe(false);
    expect(t.page.value).toBe(1);
    // With the Deck editor gone the key is the page's again.
    t.hook.unmount();
    const again = mount(null);
    press();
    expect(again.page.value).toBe(0);
  });
});
