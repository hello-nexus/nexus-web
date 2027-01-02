// @vitest-environment node
import { describe, it, expect } from 'vitest';
import {
  innerGridForSize, normalizeDeckConfig, padSlots, resolveViewSlots, updateSlotAt, swapSlots, emptyDeck,
  addPage, removePage, pageHasContent, countBoundSlots, countConfiguredSlots,
  resolveViewDials, updateDialAt, swapDialsAt, padDials, dialsInherited, countBoundFolder,
  authoredToFitted, authoredPageToFitted, gotoPageOptions, turnsWithoutPageKeys, dialsShared, hasKeptDials, setDialsShared, syncSharedDials,
} from './deckLayout';
import type { DeckConfig } from './types';

describe('innerGridForSize', () => {
  it('maps sizes to inner grid counts', () => {
    expect(innerGridForSize('2x2')).toEqual({ cols: 2, rows: 2, count: 4 });
    expect(innerGridForSize('4x2')).toEqual({ cols: 4, rows: 2, count: 8 });
    expect(innerGridForSize('4x4')).toEqual({ cols: 4, rows: 4, count: 16 });
  });
});

describe('normalizeDeckConfig', () => {
  it('returns one empty page for junk input', () => {
    expect(normalizeDeckConfig(undefined).pages).toEqual([{ slots: [] }]);
    expect(normalizeDeckConfig({}).pages).toEqual([{ slots: [] }]);
    expect(emptyDeck().pages).toEqual([{ slots: [] }]);
  });

  it('migrates a legacy single-grid { slots } config to a single page', () => {
    const cfg = normalizeDeckConfig({ slots: [{ label: 'x' }] });
    expect(cfg.pages).toHaveLength(1);
    expect(cfg.pages[0].slots[0].label).toBe('x');
  });

  it('preserves a valid { pages } config', () => {
    const cfg = normalizeDeckConfig({ pages: [{ slots: [{ label: 'p0' }] }, { slots: [{ label: 'p1' }] }] });
    expect(cfg.pages).toHaveLength(2);
    expect(cfg.pages[0].slots[0].label).toBe('p0');
    expect(cfg.pages[1].slots[0].label).toBe('p1');
  });

  it('falls back to one empty page for an empty pages array', () => {
    expect(normalizeDeckConfig({ pages: [] }).pages).toEqual([{ slots: [] }]);
  });

  it('normalizes a junk page entry to an empty page', () => {
    const cfg = normalizeDeckConfig({ pages: [null, { slots: [{ label: 'ok' }] }] });
    expect(cfg.pages[0]).toEqual({ slots: [] });
    expect(cfg.pages[1].slots[0].label).toBe('ok');
  });

  it('round-trips a monitoring action through normalize/updateSlotAt/resolveViewSlots unchanged', () => {
    const monitoringAction = {
      type: 'monitoring' as const,
      category: 'cpu' as const,
      sensor: 'summary/cpu-usage',
      style: 'segments' as const,
      color: '#4da3ff',
      showName: true,
      press: 'taskManager' as const,
    };
    const cfg = normalizeDeckConfig({ pages: [{ slots: [{ action: monitoringAction }] }] });
    expect(cfg.pages[0].slots[0].action).toEqual(monitoringAction);

    const updated = updateSlotAt(cfg, 0, [], 0, { action: monitoringAction, label: 'CPU' }, 4);
    const view = resolveViewSlots(updated, 0, [], 4);
    expect(view![0].action).toEqual(monitoringAction);
    expect(view![0].label).toBe('CPU');
  });

  it('round-trips a monitoring action carrying the v3 fields (labelText, scale, min, max) unchanged', () => {
    const monitoringAction = {
      type: 'monitoring' as const,
      category: 'cpu' as const,
      sensor: 'summary/cpu-usage',
      style: 'line' as const,
      labelText: 'My CPU',
      scale: 'fixed' as const,
      min: 10,
      max: 90,
    };
    const cfg = normalizeDeckConfig({ pages: [{ slots: [{ action: monitoringAction }] }] });
    expect(cfg.pages[0].slots[0].action).toEqual(monitoringAction);
  });

  it('maps a legacy persisted "radial" monitoring style to "segments" on read', () => {
    const legacyAction = { type: 'monitoring', category: 'cpu', sensor: 'summary/cpu-usage', style: 'radial' };
    const cfg = normalizeDeckConfig({ pages: [{ slots: [{ action: legacyAction }] }] });
    expect(cfg.pages[0].slots[0].action).toEqual({ ...legacyAction, style: 'segments' });
  });

  it('maps a legacy "radial" style nested in a folder, a sequence step, and a toggle branch', () => {
    const legacyAction = { type: 'monitoring', category: 'cpu', sensor: 'summary/cpu-usage', style: 'radial' };
    const cfg = normalizeDeckConfig({
      pages: [{
        slots: [
          { folder: { slots: [{ action: legacyAction }] } },
          { action: { type: 'sequence', steps: [{ action: legacyAction }] } },
          { action: { type: 'toggle', on: legacyAction, off: legacyAction } },
        ],
      }],
    });
    const expected = { ...legacyAction, style: 'segments' };
    const [folderSlot, sequenceSlot, toggleSlot] = cfg.pages[0].slots;
    expect(folderSlot.folder!.slots[0].action).toEqual(expected);
    expect((sequenceSlot.action as { steps: { action: unknown }[] }).steps[0].action).toEqual(expected);
    expect(toggleSlot.action).toEqual({ type: 'toggle', on: expected, off: expected });
  });

  it('leaves a monitoring action with a current style unchanged', () => {
    const action = { type: 'monitoring', category: 'cpu', sensor: 'summary/cpu-usage', style: 'backdrop' };
    const cfg = normalizeDeckConfig({ pages: [{ slots: [{ action }] }] });
    expect(cfg.pages[0].slots[0].action).toEqual(action);
  });

  it('strips a legacy text action `paste` key on read so old configs keep loading', () => {
    const legacyText = { type: 'text', text: 'hi', paste: false };
    const cfg = normalizeDeckConfig({ pages: [{ slots: [{ action: legacyText }] }] });
    expect(cfg.pages[0].slots[0].action).toEqual({ type: 'text', text: 'hi' });
  });

  it('strips a legacy paste key nested in a folder, a sequence step, and a toggle branch', () => {
    const legacyText = { type: 'text', text: 'hi', paste: true };
    const cfg = normalizeDeckConfig({
      pages: [{
        slots: [
          { folder: { slots: [{ action: legacyText }] } },
          { action: { type: 'sequence', steps: [{ action: legacyText }] } },
          { action: { type: 'toggle', on: legacyText, off: legacyText } },
        ],
      }],
    });
    const [folderSlot, sequenceSlot, toggleSlot] = cfg.pages[0].slots;
    expect(folderSlot.folder!.slots[0].action).toEqual({ type: 'text', text: 'hi' });
    expect((sequenceSlot.action as { steps: { action: unknown }[] }).steps[0].action).toEqual({ type: 'text', text: 'hi' });
    expect(toggleSlot.action).toEqual({ type: 'toggle', on: { type: 'text', text: 'hi' }, off: { type: 'text', text: 'hi' } });
  });

  it('strips a legacy paste key through the pre-pagination { slots } migration path', () => {
    const cfg = normalizeDeckConfig({ slots: [{ action: { type: 'text', text: 'hi', paste: true } }] });
    expect(cfg.pages[0].slots[0].action).toEqual({ type: 'text', text: 'hi' });
  });

  it('leaves a text action with no paste key unchanged', () => {
    const cfg = normalizeDeckConfig({ pages: [{ slots: [{ action: { type: 'text', text: 'hi' } }] }] });
    expect(cfg.pages[0].slots[0].action).toEqual({ type: 'text', text: 'hi' });
  });
});

describe('padSlots', () => {
  it('pads to count with empty slots', () => {
    expect(padSlots([{ label: 'a' }], 4)).toHaveLength(4);
    expect(padSlots([{ label: 'a' }], 4)[3]).toEqual({});
  });
  it('truncates beyond count', () => {
    expect(padSlots([{}, {}, {}, {}, {}], 4)).toHaveLength(4);
  });
});

describe('resolveViewSlots', () => {
  const deck: DeckConfig = { pages: [{ slots: [{ folder: { slots: [{ label: 'inner' }] } }] }] };
  it('resolves top-level slots padded to count', () => {
    const slots = resolveViewSlots(deck, 0, [], 4);
    expect(slots).toHaveLength(4);
    expect(slots![0].folder).toBeTruthy();
  });
  it('drills into a folder path', () => {
    expect(resolveViewSlots(deck, 0, [0], 4)![0].label).toBe('inner');
  });
  it('returns null for an invalid folder path', () => {
    expect(resolveViewSlots(deck, 0, [1], 4)).toBeNull();
  });
  it('resolves slots on a non-zero page', () => {
    const twoPages: DeckConfig = { pages: [{ slots: [{ label: 'p0' }] }, { slots: [{ label: 'p1' }] }] };
    expect(resolveViewSlots(twoPages, 1, [], 4)![0].label).toBe('p1');
  });
  it('treats an out-of-range page as empty', () => {
    expect(resolveViewSlots(deck, 5, [], 4)).toHaveLength(4);
  });
});

describe('updateSlotAt', () => {
  it('replaces a top-level slot immutably on page 0', () => {
    const deck = emptyDeck();
    const next = updateSlotAt(deck, 0, [], 2, { label: 'set' }, 4);
    expect(next).not.toBe(deck);
    expect(next.pages[0].slots[2].label).toBe('set');
    expect(deck.pages[0].slots).toHaveLength(0); // original untouched
  });
  it('replaces a slot inside a folder', () => {
    const deck: DeckConfig = { pages: [{ slots: [{ folder: { slots: [] } }] }] };
    const next = updateSlotAt(deck, 0, [0], 1, { label: 'deep' }, 4);
    expect(next.pages[0].slots[0].folder!.slots[1].label).toBe('deep');
  });
  it('replaces a slot on a non-zero page without touching other pages', () => {
    const deck: DeckConfig = { pages: [{ slots: [{ label: 'p0' }] }, { slots: [] }] };
    const next = updateSlotAt(deck, 1, [], 0, { label: 'p1-set' }, 4);
    expect(next.pages[1].slots[0].label).toBe('p1-set');
    expect(next.pages[0].slots[0].label).toBe('p0');
  });
  it('clamps an out-of-range page index instead of creating sparse pages', () => {
    const deck: DeckConfig = { pages: [{ slots: [] }, { slots: [] }] };
    const next = updateSlotAt(deck, 5, [], 0, { label: 'clamped' }, 4);
    expect(next.pages).toHaveLength(2);
    expect(next.pages[1].slots[0].label).toBe('clamped');
  });
  it('never truncates a page already longer than count - pads only, grows to the real length', () => {
    const slots = Array.from({ length: 8 }, (_, i) => ({ label: `k${i}` }));
    const deck: DeckConfig = { pages: [{ slots }] };
    const next = updateSlotAt(deck, 0, [], 1, { label: 'set' }, 4);
    expect(next.pages[0].slots).toHaveLength(8);
    expect(next.pages[0].slots[1].label).toBe('set');
    expect(next.pages[0].slots[7].label).toBe('k7');
  });
  it('never truncates a folder already longer than count - pads only, grows to the real length', () => {
    const folderSlots = Array.from({ length: 6 }, (_, i) => ({ label: `f${i}` }));
    const deck: DeckConfig = { pages: [{ slots: [{ folder: { slots: folderSlots } }] }] };
    const next = updateSlotAt(deck, 0, [0], 3, { label: 'set' }, 4);
    const folder = next.pages[0].slots[0].folder!;
    expect(folder.slots).toHaveLength(6);
    expect(folder.slots[3].label).toBe('set');
    expect(folder.slots[5].label).toBe('f5');
  });
});

describe('swapSlots', () => {
  it('swaps two slots at the top level of page 0', () => {
    const deck: DeckConfig = { pages: [{ slots: [{ label: 'a' }, { label: 'b' }] }] };
    const next = swapSlots(deck, 0, [], 0, 1, 4);
    expect(next.pages[0].slots[0].label).toBe('b');
    expect(next.pages[0].slots[1].label).toBe('a');
  });
  it('is a no-op when from === to', () => {
    const deck = emptyDeck();
    expect(swapSlots(deck, 0, [], 1, 1, 4)).toBe(deck);
  });
  it('swaps slots on a non-zero page', () => {
    const deck: DeckConfig = { pages: [{ slots: [] }, { slots: [{ label: 'a' }, { label: 'b' }] }] };
    const next = swapSlots(deck, 1, [], 0, 1, 4);
    expect(next.pages[1].slots[0].label).toBe('b');
    expect(next.pages[1].slots[1].label).toBe('a');
  });
  it('clamps an out-of-range page index instead of creating sparse pages', () => {
    const deck: DeckConfig = { pages: [{ slots: [{ label: 'a' }, { label: 'b' }] }] };
    const next = swapSlots(deck, 9, [], 0, 1, 4);
    expect(next.pages).toHaveLength(1);
    expect(next.pages[0].slots[0].label).toBe('b');
    expect(next.pages[0].slots[1].label).toBe('a');
  });
});

describe('addPage / removePage / pageHasContent', () => {
  it('appends a fresh empty page', () => {
    const deck: DeckConfig = { pages: [{ slots: [{ label: 'a' }] }] };
    const next = addPage(deck);
    expect(next.pages).toHaveLength(2);
    expect(next.pages[1]).toEqual({ slots: [] });
    expect(next.pages[0]).toBe(deck.pages[0]); // untouched
  });

  it('removes the page at the given index', () => {
    const deck: DeckConfig = { pages: [{ slots: [{ label: 'a' }] }, { slots: [{ label: 'b' }] }] };
    const next = removePage(deck, 0);
    expect(next.pages).toHaveLength(1);
    expect(next.pages[0].slots[0].label).toBe('b');
  });

  it('is a no-op removing the last remaining page', () => {
    const deck: DeckConfig = { pages: [{ slots: [{ label: 'a' }] }] };
    expect(removePage(deck, 0)).toBe(deck);
  });

  it('pageHasContent is false for an all-empty page', () => {
    expect(pageHasContent({ slots: [{}, {}] })).toBe(false);
  });

  it('pageHasContent is true when a slot has an action, icon, or label', () => {
    expect(pageHasContent({ slots: [{ action: { type: 'hotkey', keys: 'a' } }] })).toBe(true);
    expect(pageHasContent({ slots: [{ icon: { kind: 'emoji', value: '🎮' } }] })).toBe(true);
    expect(pageHasContent({ slots: [{ label: 'x' }] })).toBe(true);
  });

  it('pageHasContent is true when a nested folder slot has content', () => {
    const page = { slots: [{ folder: { slots: [{ label: 'nested' }] } }] };
    expect(pageHasContent(page)).toBe(true);
  });
});

describe('Page keys Off: turnsWithoutPageKeys', () => {
  const galleonOff = { swipe: false, encoders: 2 };
  const stackedPage = { slots: [], dials: [{}, { stack: [{ action: { type: 'volume' as const } }, { label: 'Pg', action: { type: 'page' as const } }] }] };

  it('a stacked Page dial turns pages, a stack without one or a dial past the deck does not', () => {
    expect(turnsWithoutPageKeys(stackedPage, galleonOff)).toBe(true);
    expect(turnsWithoutPageKeys({ slots: [], dials: [{ action: { type: 'page' } }] }, galleonOff)).toBe(true);
    expect(turnsWithoutPageKeys({ slots: [], dials: [{ action: { type: 'page' }, stack: [{ action: { type: 'volume' } }, { action: { type: 'micVolume' } }] }] }, galleonOff)).toBe(false);
    expect(turnsWithoutPageKeys(stackedPage, { swipe: false, encoders: 1 })).toBe(false);
    expect(turnsWithoutPageKeys({ slots: [] }, galleonOff)).toBe(false);
    expect(turnsWithoutPageKeys({ slots: [] }, { swipe: true, encoders: 4 })).toBe(true);
  });
});

describe('same dials on every page', () => {
  const vol = { action: { type: 'volume' as const } };
  const page = { action: { type: 'page' as const } };

  it('an existing deck is shared only when every page already has the same dials, one page, or no dials', () => {
    expect(dialsShared({ pages: [{ slots: [] }] })).toBe(true);
    expect(dialsShared({ pages: [{ slots: [], dials: [vol] }] })).toBe(true);
    expect(dialsShared({ pages: [{ slots: [] }, { slots: [] }] })).toBe(true);
    expect(dialsShared({ pages: [{ slots: [], dials: [vol, {}] }, { slots: [], dials: [vol] }] })).toBe(true);
    expect(dialsShared({ pages: [{ slots: [], dials: [vol] }, { slots: [], dials: [page] }] })).toBe(false);
    expect(dialsShared({ pages: [{ slots: [], dials: [vol] }, { slots: [] }] })).toBe(false);
  });

  it('the stored choice wins over the derived one', () => {
    expect(dialsShared({ pages: [{ slots: [], dials: [vol] }], dialsPerPage: true })).toBe(false);
    expect(dialsShared({ pages: [{ slots: [], dials: [vol] }, { slots: [] }], dialsPerPage: false })).toBe(true);
  });

  it('a saved deck reads back its choice and kept dials, and a deck saved without them stays derived', () => {
    const saved = normalizeDeckConfig(JSON.parse(JSON.stringify({ pages: [{ slots: [], dials: [vol] }, { slots: [], dials: [vol], keptDials: [page] }], dialsPerPage: false })));
    expect(saved.dialsPerPage).toBe(false);
    expect(saved.pages[1].keptDials).toEqual([page]);
    const legacy = normalizeDeckConfig({ pages: [{ slots: [], dials: [vol] }, { slots: [], dials: [page] }] });
    expect(legacy.dialsPerPage).toBeUndefined();
    expect(dialsShared(legacy)).toBe(false);
  });

  it('switching to shared uses page 1\'s dials on every page and keeps the pages whose own differ', () => {
    const deck: DeckConfig = { pages: [{ slots: [], dials: [vol] }, { slots: [], dials: [page] }, { slots: [] }, { slots: [], dials: [vol] }] };
    const next = setDialsShared(deck, true);
    expect(next.dialsPerPage).toBe(false);
    expect(next.pages.map(p => p.dials)).toEqual([[vol], [vol], [vol], [vol]]);
    expect(next.pages.map(p => p.keptDials)).toEqual([undefined, [page], [], undefined]);
    expect(hasKeptDials(next)).toBe(true);
  });

  it('a page with no dials of its own records an empty list that is not shown as kept', () => {
    const next = setDialsShared({ pages: [{ slots: [], dials: [vol] }, { slots: [] }, { slots: [], dials: [{}] }] }, true);
    expect(next.pages.map(p => p.keptDials)).toEqual([undefined, [], [{}]]);
    expect(hasKeptDials(next)).toBe(false);
  });

  it('switching back to per page restores kept dials and starts every other page with the shared ones', () => {
    const shared = setDialsShared({ pages: [{ slots: [], dials: [vol] }, { slots: [], dials: [page] }, { slots: [] }] }, true);
    const added = addPage(shared, true);
    const next = setDialsShared(added, false);
    expect(next.dialsPerPage).toBe(true);
    expect(next.pages.map(p => p.dials)).toEqual([[vol], [page], [], [vol]]);
    expect(hasKeptDials(next)).toBe(false);
  });

  it('switching to per page drops hotkey bindings from the copies, so page 1 keeps its own', () => {
    const custom = { action: { type: 'custom' as const, push: { type: 'hotkey' as const, keys: 'A' }, hotkeyTags: { push: 'hk1' } } };
    const shared: DeckConfig = { pages: [{ slots: [], dials: [custom] }, { slots: [], dials: [custom] }], dialsPerPage: false };
    const next = setDialsShared(shared, false);
    expect(next.pages[0].dials?.[0].action).toHaveProperty('hotkeyTags');
    expect(next.pages[1].dials?.[0].action).not.toHaveProperty('hotkeyTags');
  });

  it('a shared write copies one page\'s dials to every page and leaves kept dials alone', () => {
    const deck: DeckConfig = { pages: [{ slots: [], dials: [vol] }, { slots: [], dials: [page], keptDials: [vol] }] };
    const next = syncSharedDials(deck, 1);
    expect(next.pages.map(p => p.dials)).toEqual([[page], [page]]);
    expect(next.pages[1].keptDials).toEqual([vol]);
    expect(next.pages[0].dials).not.toBe(next.pages[1].dials);
  });

  it('a new page gets the shared dials, and starts empty without them', () => {
    const deck: DeckConfig = { pages: [{ slots: [{ label: 'a' }], dials: [vol, page] }] };
    expect(addPage(deck, true).pages[1]).toEqual({ slots: [], dials: [vol, page] });
    expect(addPage(deck).pages[1]).toEqual({ slots: [] });
    expect(addPage(deck, false).pages[1]).toEqual({ slots: [] });
  });

  it('with Page keys Off and a shared Page dial, every page turns without arrows', () => {
    const off = { swipe: false, encoders: 2 };
    let deck: DeckConfig = { pages: [{ slots: [], dials: [{}, page] }] };
    deck = addPage(addPage(deck, true), true);
    expect(deck.pages.every(p => turnsWithoutPageKeys(p, off))).toBe(true);
  });
});

describe('countConfiguredSlots', () => {
  it('counts icon/label-only slots that countBoundSlots misses (pageHasContent triggers on these too)', () => {
    const slots = [{ icon: { kind: 'emoji' as const, value: '🎮' } }, { label: 'x' }, {}];
    expect(countBoundSlots(slots)).toBe(0);
    expect(countConfiguredSlots(slots)).toBe(2);
  });

  it('counts an action slot the same way countBoundSlots does', () => {
    const slots = [{ action: { type: 'hotkey' as const, keys: 'a' } }];
    expect(countConfiguredSlots(slots)).toBe(countBoundSlots(slots));
    expect(countConfiguredSlots(slots)).toBe(1);
  });

  it('recurses into a folder\'s own configured slots', () => {
    const slots = [{ folder: { slots: [{ label: 'a' }, { icon: { kind: 'emoji' as const, value: '🎮' } }] } }];
    // The folder itself (icon/label/action-less but content-bearing via its
    // children, matching slotHasContent) plus its 2 configured children.
    expect(countConfiguredSlots(slots)).toBe(3);
  });

  it('does not count a folder with no configured content anywhere inside it (matches pageHasContent)', () => {
    const slots = [{ folder: { slots: [{}, {}] } }];
    expect(countConfiguredSlots(slots)).toBe(0);
    expect(pageHasContent({ slots })).toBe(false);
  });
});

describe('dials', () => {
  const deck: DeckConfig = {
    pages: [{
      slots: [{ folder: { slots: [{ label: 'f0' }] } }, { folder: { slots: [], dials: [{ label: 'own' }] } }],
      dials: [{ label: 'a' }, { label: 'b' }],
    }],
  };

  it('normalizeDeckConfig keeps page and folder dials', () => {
    expect(normalizeDeckConfig(deck)).toEqual(deck);
  });

  it('padDials pads with empty dials and truncates', () => {
    expect(padDials([{ label: 'a' }], 3)).toEqual([{ label: 'a' }, {}, {}]);
    expect(padDials([{ label: 'a' }, { label: 'b' }], 1)).toEqual([{ label: 'a' }]);
  });

  it('a folder without dials shows the page dials; one with dials shows its own', () => {
    expect(resolveViewDials(deck, 0, [], 2)).toEqual([{ label: 'a' }, { label: 'b' }]);
    expect(resolveViewDials(deck, 0, [0], 2)).toEqual([{ label: 'a' }, { label: 'b' }]);
    expect(resolveViewDials(deck, 0, [1], 2)).toEqual([{ label: 'own' }, {}]);
  });

  it('updateDialAt on a page keeps slots and the other dials', () => {
    const next = updateDialAt(deck, 0, [], 1, { label: 'B' }, 2);
    expect(next.pages[0].dials).toEqual([{ label: 'a' }, { label: 'B' }]);
    expect(next.pages[0].slots).toBe(deck.pages[0].slots);
  });

  it('updateDialAt in a folder without dials materializes a copy of the enclosing set', () => {
    const next = updateDialAt(deck, 0, [0], 0, { label: 'X' }, 2);
    expect(next.pages[0].slots[0].folder?.dials).toEqual([{ label: 'X' }, { label: 'b' }]);
    expect(next.pages[0].dials).toEqual([{ label: 'a' }, { label: 'b' }]);
  });

  it('swapDialsAt swaps within the level', () => {
    expect(swapDialsAt(deck, 0, [], 0, 1, 2).pages[0].dials).toEqual([{ label: 'b' }, { label: 'a' }]);
    expect(swapDialsAt(deck, 0, [], 1, 1, 2)).toBe(deck);
  });

  it('slot writes and swaps keep the page dials and the folder dials', () => {
    const afterUpdate = updateSlotAt(deck, 0, [1], 0, { label: 'z' }, 4);
    expect(afterUpdate.pages[0].dials).toEqual(deck.pages[0].dials);
    expect(afterUpdate.pages[0].slots[1].folder?.dials).toEqual([{ label: 'own' }]);
    const afterSwap = swapSlots(deck, 0, [], 0, 1, 4);
    expect(afterSwap.pages[0].dials).toEqual(deck.pages[0].dials);
  });

  it('a write on a deck with fewer dials keeps the preset\'s extra dials', () => {
    const wide: DeckConfig = { pages: [{ slots: [], dials: [{ label: '1' }, { label: '2' }, { label: '3' }, { label: '4' }, { label: '5' }, { label: '6' }] }] };
    expect(updateDialAt(wide, 0, [], 0, { label: 'X' }, 4).pages[0].dials).toHaveLength(6);
    expect(swapDialsAt(wide, 0, [], 0, 1, 4).pages[0].dials).toHaveLength(6);
  });

  it('materializing a folder\'s dials copies the whole inherited set', () => {
    const wide: DeckConfig = { pages: [{ slots: [{ folder: { slots: [] } }], dials: [{ label: '1' }, { label: '2' }, { label: '3' }] }] };
    expect(updateDialAt(wide, 0, [0], 0, { label: 'X' }, 2).pages[0].slots[0].folder?.dials).toEqual([{ label: 'X' }, { label: '2' }, { label: '3' }]);
  });

  it('reports a folder without its own dials as inheriting', () => {
    expect(dialsInherited(deck, 0, [])).toBe(false);
    expect(dialsInherited(deck, 0, [0])).toBe(true);
    expect(dialsInherited(deck, 0, [1])).toBe(false);
  });

  it('dial-only pages and folders count as content', () => {
    expect(pageHasContent({ slots: [], dials: [{ action: { type: 'page' } }] })).toBe(true);
    expect(pageHasContent({ slots: [], dials: [{}] })).toBe(false);
    expect(pageHasContent({ slots: [{ folder: { slots: [], dials: [{ stack: [{}, { label: 'x' }] }] } }] })).toBe(true);
    expect(countBoundFolder({ slots: [{ label: 'a', action: { type: 'page', op: 'next' } }], dials: [{ label: 'd' }, {}] })).toBe(2);
    expect(countConfiguredSlots([{ folder: { slots: [], dials: [{ label: 'd' }] } }])).toBe(2);
  });
});

describe('hotkey tags on dials', () => {
  const tagged = { type: 'custom', push: { type: 'hotkey', keys: 'a' }, hotkeyTags: { push: 'mine' } } as const;
  const deck: DeckConfig = {
    pages: [{ slots: [{ folder: { slots: [] } }], dials: [{ action: tagged }, { stack: [{ action: tagged }, {}] }] }],
  };

  it('a folder copying the page dials on its first write does not share their tags', () => {
    const next = updateDialAt(deck, 0, [0], 1, { label: 'edited' }, 2);
    const folderDials = next.pages[0].slots[0].folder!.dials!;
    expect(folderDials[0].action).toEqual({ type: 'custom', push: { type: 'hotkey', keys: 'a' } });
    expect(folderDials[1].label).toBe('edited');
    // The page level keeps its tag.
    expect((next.pages[0].dials![0].action as { hotkeyTags?: unknown }).hotkeyTags).toEqual({ push: 'mine' });
  });

  it('strips tags from stacked entries of the copy too', () => {
    const next = updateDialAt(deck, 0, [0], 0, { label: 'x' }, 2);
    const stackEntry = next.pages[0].slots[0].folder!.dials![1].stack![0];
    expect((stackEntry.action as { hotkeyTags?: unknown }).hotkeyTags).toBeUndefined();
  });

  it('a folder that already has its own dials keeps its tags', () => {
    const own: DeckConfig = { pages: [{ slots: [{ folder: { slots: [], dials: [{ action: tagged }] } }] }] };
    const next = updateDialAt(own, 0, [0], 1, { label: 'y' }, 2);
    expect((next.pages[0].slots[0].folder!.dials![0].action as { hotkeyTags?: unknown }).hotkeyTags).toEqual({ push: 'mine' });
  });
});

describe('authored to fitted positions', () => {
  const slots = Array.from({ length: 6 }, (_, i) => ({ label: String(i) }));
  const preset = { cols: 3, rows: 2, deck: { pages: [{ slots }, { slots: [{ label: 'p2' }] }] } };
  const grid = { cols: 2, rows: 2, kind: 'physical' as const };

  it('finds an overflowed key on a later fitted page at a shifted index', () => {
    const at = authoredToFitted(preset, grid, 0, 5);
    expect(at).not.toBeNull();
    expect(at!.page).toBeGreaterThan(0);
  });

  it('keeps a key that fits where it was on the first page', () => {
    expect(authoredToFitted(preset, grid, 0, 0)).toEqual({ page: 0, index: 0 });
  });

  it('maps an authored page to the first fitted page it starts on', () => {
    const second = authoredPageToFitted(preset, grid, 1);
    expect(second).toBeGreaterThan(0);
    expect(authoredPageToFitted(preset, grid, 9)).toBeNull();
  });
});

describe('gotoPageOptions and removePage goto shift (NEX-629)', () => {
  it('numbers each authored page by its first fitted chunk, matching the page strip', () => {
    expect(gotoPageOptions([0, 2, 3])).toEqual([{ value: '0', n: 1 }, { value: '2', n: 3 }, { value: '3', n: 4 }]);
  });

  it('removePage shifts goto targets past the removed page, folders included, and leaves the rest', () => {
    const goto = (target: number) => ({ action: { type: 'page' as const, op: 'goto' as const, target } });
    const deck: DeckConfig = { pages: [{ slots: [goto(2)] }, { slots: [] }, { slots: [goto(0), { folder: { slots: [goto(2)] } }] }] };
    const next = removePage(deck, 1);
    expect(next.pages).toHaveLength(2);
    expect(next.pages[0].slots[0].action).toEqual({ type: 'page', op: 'goto', target: 1 });
    expect(next.pages[1].slots[0].action).toEqual({ type: 'page', op: 'goto', target: 0 });
    expect(next.pages[1].slots[1].folder!.slots[0].action).toEqual({ type: 'page', op: 'goto', target: 1 });
  });

  it('removePage keeps a goto at the removed page pointing at its replacement, clamped to the last page', () => {
    const goto = (target: number) => ({ action: { type: 'page' as const, op: 'goto' as const, target } });
    const withGotos = (): DeckConfig => ({ pages: [{ slots: [goto(1), { folder: { slots: [goto(1)] } }] }, { slots: [] }, { slots: [goto(2)] }] });
    // Removed middle page: a goto at it now reaches the page that took its index.
    const middle = removePage(withGotos(), 1);
    expect(middle.pages[0].slots[0].action).toEqual({ type: 'page', op: 'goto', target: 1 });
    expect(middle.pages[0].slots[1].folder!.slots[0].action).toEqual({ type: 'page', op: 'goto', target: 1 });
    // Removed last page: a goto at it clamps to the last remaining page (index 1), folders included.
    const deck: DeckConfig = { pages: [{ slots: [goto(2), { folder: { slots: [goto(2)] } }] }, { slots: [] }, { slots: [] }] };
    const last = removePage(deck, 2);
    expect(last.pages[0].slots[0].action).toEqual({ type: 'page', op: 'goto', target: 1 });
    expect(last.pages[0].slots[1].folder!.slots[0].action).toEqual({ type: 'page', op: 'goto', target: 1 });
  });
});
