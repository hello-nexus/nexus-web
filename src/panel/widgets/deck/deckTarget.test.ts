// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { dialsShared } from './deckLayout';
import { makePresetDeckTarget, resolveTargetDials, resolveTargetView, slotCountAtDepth, slotPathAt, type DeckTarget } from './deckTarget';
import type { DeckPresetFull } from '../../../api/deck';
import type { DeckConfig, DeckSlot } from './types';

function preset(deck: DeckConfig, cols = 3, rows = 2): DeckPresetFull {
  return { id: 'p1', name: 'Preset', cols, rows, pageCount: deck.pages.length, deck };
}

// The preset's own authored grid, so fitToGrid is an identity chunk-wise -
// every test below that isn't specifically about fitting uses this so it
// exercises the same before/after behaviour as the pre-fitted-target code.
const IDENTITY_GRID = { cols: 3, rows: 2 };

describe('slotCountAtDepth', () => {
  it('widget targets hold the same count at every depth', () => {
    const t = { kind: 'widget' as const, keyCount: 8 };
    expect(slotCountAtDepth(t, 0)).toBe(8);
    expect(slotCountAtDepth(t, 1)).toBe(8);
    expect(slotCountAtDepth(t, 2)).toBe(8);
  });

  it('physical targets reserve a Back key at every depth >= 1', () => {
    const t = { kind: 'physical' as const, keyCount: 6 };
    expect(slotCountAtDepth(t, 0)).toBe(6);
    expect(slotCountAtDepth(t, 1)).toBe(5);
    expect(slotCountAtDepth(t, 2)).toBe(5);
  });

  it('clamps at zero for a 1-key physical deck (Pedal-class, no images anyway)', () => {
    expect(slotCountAtDepth({ kind: 'physical', keyCount: 1 }, 1)).toBe(0);
  });
});

describe('slotPathAt', () => {
  it('joins the folder chain and index with dots', () => {
    expect(slotPathAt([], 3)).toBe('3');
    expect(slotPathAt([2, 1], 5)).toBe('2.1.5');
  });
});

describe('makePresetDeckTarget - cols/rows/keyCount/config reflect the INSTANCE grid', () => {
  it('a same-size instance renders an identity fit (content unchanged, padded to keyCount)', () => {
    const target = makePresetDeckTarget(preset({ pages: [{ slots: [{ label: 'a' }] }] }), IDENTITY_GRID, 'widget', vi.fn());
    expect(target.kind).toBe('widget');
    expect(target.cols).toBe(3);
    expect(target.rows).toBe(2);
    expect(target.keyCount).toBe(6);
    expect(target.config.pages[0].slots).toHaveLength(6);
    expect(target.config.pages[0].slots[0].label).toBe('a');
  });

  it('a smaller instance grid renders the FITTED (not authored) size - what the user actually sees', () => {
    // Authored 3x2 (6 keys), instance only 2x2 (4 keys): no overflow here
    // (single slot fits), so cols/rows/keyCount/config all read as 2x2.
    const target = makePresetDeckTarget(preset({ pages: [{ slots: [{ label: 'a' }] }] }), { cols: 2, rows: 2 }, 'widget', vi.fn());
    expect(target.cols).toBe(2);
    expect(target.rows).toBe(2);
    expect(target.keyCount).toBe(4);
    expect(target.config.pages[0].slots).toHaveLength(4);
    expect(target.config.pages[0].slots[0].label).toBe('a');
  });
});

describe('makePresetDeckTarget - writes translate the fitted view back to the authored preset', () => {
  it('updateSlot saves the full updated tree (identity fit)', () => {
    const save = vi.fn();
    const target = makePresetDeckTarget(preset({ pages: [{ slots: [] }] }), IDENTITY_GRID, 'widget', save);
    target.updateSlot(0, [], 1, { label: 'x' });
    expect(save).toHaveBeenCalledTimes(1);
    const next = save.mock.calls[0][0] as DeckConfig;
    expect(next.pages[0].slots[1].label).toBe('x');
  });

  it('updateSlot writes into the given page only', () => {
    const save = vi.fn();
    const target = makePresetDeckTarget(
      preset({ pages: [{ slots: [{ label: 'p0' }] }, { slots: [] }] }), IDENTITY_GRID, 'widget', save,
    );
    // Fitted slot 0 of page 1 is the auto prev key; slot 1 is authored slot 0.
    target.updateSlot(1, [], 1, { label: 'p1' });
    const next = save.mock.calls[0][0] as DeckConfig;
    expect(next.pages[0].slots[0].label).toBe('p0');
    expect(next.pages[1].slots[0].label).toBe('p1');
  });

  it('swapSlots saves the swapped tree and is a no-op for from === to', () => {
    const save = vi.fn();
    const target = makePresetDeckTarget(
      preset({ pages: [{ slots: [{ label: 'a' }, { label: 'b' }] }] }), IDENTITY_GRID, 'widget', save,
    );
    target.swapSlots(0, [], 0, 1);
    expect(save).toHaveBeenCalledTimes(1);
    const next = save.mock.calls[0][0] as DeckConfig;
    expect(next.pages[0].slots[0].label).toBe('b');
    expect(next.pages[0].slots[1].label).toBe('a');
  });

  it('swapSlots is a no-op call when from === to (no save)', () => {
    const save = vi.fn();
    const target = makePresetDeckTarget(preset({ pages: [{ slots: [{ label: 'a' }] }] }), IDENTITY_GRID, 'physical', save);
    target.swapSlots(0, [], 0, 0);
    expect(save).not.toHaveBeenCalled();
  });

  it('addPage saves an appended AUTHORED empty page', () => {
    const save = vi.fn();
    const target = makePresetDeckTarget(preset({ pages: [{ slots: [{ label: 'a' }] }] }), IDENTITY_GRID, 'widget', save);
    target.addPage();
    const next = save.mock.calls[0][0] as DeckConfig;
    expect(next.pages).toHaveLength(2);
    expect(next.pages[1]).toEqual({ slots: [] });
  });

  it('removePage saves the deck with that page removed (identity fit: fitted page N is authored page N)', () => {
    const save = vi.fn();
    const target = makePresetDeckTarget(
      preset({ pages: [{ slots: [{ label: 'a' }] }, { slots: [{ label: 'b' }] }] }), IDENTITY_GRID, 'widget', save,
    );
    target.removePage(0);
    const next = save.mock.calls[0][0] as DeckConfig;
    expect(next.pages).toHaveLength(1);
    expect(next.pages[0].slots[0].label).toBe('b');
  });

  it('removePageKeyCount counts the authored page\'s bound keys (identity fit: fitted page N is authored page N)', () => {
    const target = makePresetDeckTarget(
      preset({ pages: [{ slots: [{ action: { type: 'openUrl', url: 'a' } }] }, { slots: [{ action: { type: 'openUrl', url: 'b' } }, { action: { type: 'openUrl', url: 'c' } }] }] }),
      IDENTITY_GRID, 'widget', vi.fn(),
    );
    expect(target.removePageKeyCount(0)).toBe(1);
    expect(target.removePageKeyCount(1)).toBe(2);
  });

  it('setTitleDefault saves the deck-wide default title style', () => {
    const save = vi.fn();
    const target = makePresetDeckTarget(preset({ pages: [{ slots: [] }] }), IDENTITY_GRID, 'widget', save);
    target.setTitleDefault({ show: true, bold: true });
    const next = save.mock.calls[0][0] as DeckConfig;
    expect(next.defaultTitleStyle).toEqual({ show: true, bold: true });
  });

  it('reserves a Back key when updating a slot inside a folder (physical kind)', () => {
    const config: DeckConfig = { pages: [{ slots: [{ folder: { slots: [{ label: 'inner' }] } }] }] };
    const save = vi.fn();
    const target = makePresetDeckTarget(preset(config), IDENTITY_GRID, 'physical', save);
    target.updateSlot(0, [0], 2, { label: 'set' });
    expect(save).toHaveBeenCalledTimes(1);
    const next = save.mock.calls[0][0] as DeckConfig;
    // Folder level holds keyCount-1 = 5 slots (6-key target); index 2 is in range.
    expect(next.pages[0].slots[0].folder!.slots[2].label).toBe('set');
  });
});

describe('makePresetDeckTarget - overflow (chunked) writes and read-only auto keys', () => {
  // Authored 3x3 (9 keys) on a 6-key instance chunks into 2 fitted pages:
  // fitted page 0 = authored[0..4] + auto-next; fitted page 1 = auto-prev + authored[5..8].
  function overflowPreset() {
    const slots = Array.from({ length: 9 }, (_, i) => ({ label: `k${i}` }));
    return preset({ pages: [{ slots }] }, 3, 3);
  }

  it('updateSlot on a content key in the second fitted page writes to its real authored index', () => {
    const save = vi.fn();
    const target = makePresetDeckTarget(overflowPreset(), { cols: 3, rows: 2 }, 'widget', save);
    // Fitted page 1, index 1 = authored slot 5 (index 0 there is the auto-prev key).
    target.updateSlot(1, [], 1, { label: 'edited' });
    expect(save).toHaveBeenCalledTimes(1);
    const next = save.mock.calls[0][0] as DeckConfig;
    expect(next.pages[0].slots[5].label).toBe('edited');
  });

  it('updateSlot on the synthesized auto-next key is a silent no-op', () => {
    const save = vi.fn();
    const target = makePresetDeckTarget(overflowPreset(), { cols: 3, rows: 2 }, 'widget', save);
    expect(target.config.pages[0].slots[5].auto).toBe(true);
    target.updateSlot(0, [], 5, { label: 'nope' });
    expect(save).not.toHaveBeenCalled();
  });

  it('swapSlots refuses to swap when either side is an auto key', () => {
    const save = vi.fn();
    const target = makePresetDeckTarget(overflowPreset(), { cols: 3, rows: 2 }, 'widget', save);
    target.swapSlots(0, [], 0, 5); // index 5 is the auto-next key
    expect(save).not.toHaveBeenCalled();
  });

  it('removePage(1) removes the authored page that produced fitted page 1 (same authored page as fitted page 0)', () => {
    const save = vi.fn();
    const secondAuthoredPage = { slots: [{ label: 'p1' }] };
    const bigPreset = preset({ pages: [{ slots: Array.from({ length: 9 }, (_, i) => ({ label: `k${i}` })) }, secondAuthoredPage] }, 3, 3);
    const target = makePresetDeckTarget(bigPreset, { cols: 3, rows: 2 }, 'widget', save);
    // 3 fitted pages total: 2 chunked from authored page 0, 1 from authored page 1.
    expect(target.config.pages).toHaveLength(3);
    const nextFittedPage = target.removePage(1); // still chunked from authored page 0
    const next = save.mock.calls[0][0] as DeckConfig;
    expect(next.pages).toHaveLength(1);
    expect(next.pages[0].slots[0].label).toBe('p1');
    // Fitted page 0 is the first (only remaining) chunk of authored page 0.
    expect(nextFittedPage).toBe(0);
  });

  it('removePage returns a fitted index OUTSIDE the whole removed authored page\'s chunk group, not naively page - 1', () => {
    const save = vi.fn();
    // Authored A (9 keys, chunks to fitted[0,1]) + B (9 keys, chunks to
    // fitted[2,3,4]: B also reserves prev and next) + C (1 key, fitted[5]).
    // Removing fitted page 3 (B's SECOND
    // chunk): a naive page-1 (= 2) would land back inside B's own group,
    // which is being deleted along with it.
    const nineKeys = () => Array.from({ length: 9 }, (_, i) => ({ label: `k${i}` }));
    const threePages = preset({ pages: [{ slots: nineKeys() }, { slots: nineKeys() }, { slots: [{ label: 'c' }] }] }, 3, 3);
    const target = makePresetDeckTarget(threePages, { cols: 3, rows: 2 }, 'widget', save);
    expect(target.config.pages).toHaveLength(6);
    const nextFittedPage = target.removePage(3);
    const next = save.mock.calls[0][0] as DeckConfig;
    expect(next.pages).toHaveLength(2); // A and C remain
    // Lands on the last fitted chunk of A (the preceding authored page), not
    // inside B's now-deleted group.
    expect(nextFittedPage).toBe(1);
  });

  it('authoredPageCount counts AUTHORED pages, never the fitted/chunked count', () => {
    const nineKeys = () => Array.from({ length: 9 }, (_, i) => ({ label: `k${i}` }));
    const bigPreset = preset({ pages: [{ slots: nineKeys() }] }, 3, 3);
    const target = makePresetDeckTarget(bigPreset, { cols: 3, rows: 2 }, 'widget', vi.fn());
    // One authored page chunks into 2 fitted pages here.
    expect(target.config.pages).toHaveLength(2);
    expect(target.authoredPageCount).toBe(1);
  });

  it('removePageKeyCount reports the WHOLE authored page\'s key count on every fitted chunk of it, not just what that chunk shows', () => {
    const bound9 = { pages: [{ slots: Array.from({ length: 9 }, (_, i) => ({ action: { type: 'openUrl' as const, url: `u${i}` } })) }] };
    const bigPreset = preset(bound9, 3, 3);
    const target = makePresetDeckTarget(bigPreset, { cols: 3, rows: 2 }, 'widget', vi.fn());
    // Chunked into 2 fitted pages, both from the same 9-key authored page.
    expect(target.config.pages).toHaveLength(2);
    expect(target.removePageKeyCount(0)).toBe(9);
    expect(target.removePageKeyCount(1)).toBe(9);
  });

  it('removePageKeyCount never reports 0 for a page holding only icon/label keys (matches pageHasContent, unlike the narrower countBoundSlots)', () => {
    const iconOnly = { pages: [{ slots: [{ icon: { kind: 'lucide' as const, value: 'Star' } }, { label: 'x' }] }] };
    const target = makePresetDeckTarget(preset(iconOnly), IDENTITY_GRID, 'widget', vi.fn());
    expect(target.removePageKeyCount(0)).toBe(2);
  });
});

describe('makePresetDeckTarget - a write never truncates authored content past the fitted view', () => {
  it('editing a 2x2 preset whose page already grew to 12 real slots on a bigger deck keeps all 12 (repro A)', () => {
    const grownSlots = Array.from({ length: 12 }, (_, i) => ({ label: `k${i}` }));
    const grownPreset = preset({ pages: [{ slots: grownSlots }] }, 2, 2);
    const save = vi.fn();
    const target = makePresetDeckTarget(grownPreset, { cols: 2, rows: 2 }, 'widget', save);
    target.updateSlot(0, [], 1, { label: 'edited' });
    expect(save).toHaveBeenCalledTimes(1);
    const next = save.mock.calls[0][0] as DeckConfig;
    expect(next.pages[0].slots).toHaveLength(12);
    expect(next.pages[0].slots[1].label).toBe('edited');
    expect(next.pages[0].slots[11].label).toBe('k11');
  });

  it('editing inside a 10-key folder from a 2x2 widget keeps all 10 folder slots (repro B)', () => {
    const folderSlots = Array.from({ length: 10 }, (_, i) => ({ label: `f${i}` }));
    const bigPreset = preset({ pages: [{ slots: [{ folder: { slots: folderSlots } }] }] }, 4, 3);
    const save = vi.fn();
    const target = makePresetDeckTarget(bigPreset, { cols: 2, rows: 2 }, 'widget', save);
    target.updateSlot(0, [0], 2, { label: 'edited' });
    expect(save).toHaveBeenCalledTimes(1);
    const next = save.mock.calls[0][0] as DeckConfig;
    const folder = next.pages[0].slots[0].folder!;
    expect(folder.slots).toHaveLength(10);
    expect(folder.slots[2].label).toBe('edited');
    expect(folder.slots[9].label).toBe('f9');
  });
});

describe('makePresetDeckTarget - writes to a closing overflow chunk\'s blank cells (authored origin past authoredKeyCount)', () => {
  // Authored 8x4 (32 keys) filled to capacity, fitted to a 6-key (3x2) target
  // chunks into 7 fitted pages; the last one is [auto-prev, k29, k30, k31, -, -]
  // - the two trailing blanks have authored origins 32 and 33, past the
  // preset's own 32-key declared size.
  function fullXlPreset() {
    const slots = Array.from({ length: 32 }, (_, i) => ({ label: `k${i}` }));
    return preset({ pages: [{ slots }] }, 8, 4);
  }

  it('updateSlot on a blank cell past authoredKeyCount writes (never silently drops)', () => {
    const save = vi.fn();
    const target = makePresetDeckTarget(fullXlPreset(), { cols: 3, rows: 2 }, 'physical', save);
    expect(target.config.pages).toHaveLength(8);
    const lastPage = target.config.pages[7].slots;
    expect(lastPage.map(s => s.label ?? (s.auto ? 'auto' : undefined))).toEqual(['auto', 'k29', 'k30', 'k31', undefined, undefined]);

    target.updateSlot(7, [], 4, { label: 'new' });
    expect(save).toHaveBeenCalledTimes(1);
    const next = save.mock.calls[0][0] as DeckConfig;
    expect(next.pages[0].slots).toHaveLength(33);
    expect(next.pages[0].slots[32].label).toBe('new');
  });

  it('swapSlots between two blank cells past authoredKeyCount does not corrupt the deck with sparse holes', () => {
    const save = vi.fn();
    const target = makePresetDeckTarget(fullXlPreset(), { cols: 3, rows: 2 }, 'physical', save);
    target.swapSlots(7, [], 4, 5);
    expect(save).toHaveBeenCalledTimes(1);
    const next = save.mock.calls[0][0] as DeckConfig;
    expect(next.pages[0].slots).toHaveLength(34);
    expect(next.pages[0].slots.every(s => s !== undefined && s !== null)).toBe(true);

    // A saved deck with no sparse holes must re-fit without throwing.
    expect(() => makePresetDeckTarget({ ...fullXlPreset(), deck: next }, { cols: 3, rows: 2 }, 'physical', vi.fn())).not.toThrow();
  });

  it('tolerates a null/undefined slot already present in the preset (defensive - treats it as empty)', () => {
    const corrupted: DeckConfig = { pages: [{ slots: [{ label: 'a' }, null as unknown as DeckSlot, { label: 'c' }] }] };
    expect(() => makePresetDeckTarget(preset(corrupted), IDENTITY_GRID, 'widget', vi.fn())).not.toThrow();
    const target = makePresetDeckTarget(preset(corrupted), IDENTITY_GRID, 'widget', vi.fn());
    expect(target.config.pages[0].slots[1]).toEqual({});
  });
});

describe('resolveTargetView', () => {
  it('pads the root view to the physical target keyCount', () => {
    const target: DeckTarget = makePresetDeckTarget(preset({ pages: [{ slots: [{ label: 'a' }] }] }), IDENTITY_GRID, 'physical', vi.fn());
    const view = resolveTargetView(target, 0, []);
    expect(view).toHaveLength(6);
    expect(view![0].label).toBe('a');
  });

  it('pads a folder view to keyCount - 1 (Back reserved)', () => {
    const config: DeckConfig = { pages: [{ slots: [{ folder: { slots: [{ label: 'x' }] } }] }] };
    const target: DeckTarget = makePresetDeckTarget(preset(config), IDENTITY_GRID, 'physical', vi.fn());
    const view = resolveTargetView(target, 0, [0]);
    expect(view).toHaveLength(5);
    expect(view![0].label).toBe('x');
  });

  it('resolves the view for a non-zero page', () => {
    const config: DeckConfig = { pages: [{ slots: [{ label: 'p0' }] }, { slots: [{ label: 'p1' }] }] };
    const target: DeckTarget = makePresetDeckTarget(preset(config), IDENTITY_GRID, 'physical', vi.fn());
    const view = resolveTargetView(target, 1, []);
    expect(view![0].auto).toBe(true);
    expect(view![1].label).toBe('p1');
  });
});

describe('makePresetDeckTarget - dials', () => {
  const dialDeck: DeckConfig = {
    pages: [{ slots: [{ label: 'a' }], dials: [{ label: 'd0' }, { label: 'd1' }] }],
  };

  it('exposes the instance dial count and resolves the page dials', () => {
    const target = makePresetDeckTarget(preset(dialDeck), { ...IDENTITY_GRID, dials: 4 }, 'physical', vi.fn());
    expect(target.dialCount).toBe(4);
    expect(resolveTargetDials(target, 0, [])).toEqual([{ label: 'd0' }, { label: 'd1' }, {}, {}]);
  });

  it('a widget target has no dials', () => {
    const target = makePresetDeckTarget(preset(dialDeck), IDENTITY_GRID, 'widget', vi.fn());
    expect(target.dialCount).toBe(0);
    target.updateDial(0, [], 0, { label: 'x' });
  });

  it('updateDial saves through to the authored page and keeps the slots', () => {
    const save = vi.fn();
    const target = makePresetDeckTarget(preset(dialDeck), { ...IDENTITY_GRID, dials: 2 }, 'physical', save);
    target.updateDial(0, [], 1, { label: 'D1' });
    const saved = save.mock.calls[0][0] as DeckConfig;
    expect(saved.pages[0].dials).toEqual([{ label: 'd0' }, { label: 'D1' }]);
    expect(saved.pages[0].slots[0].label).toBe('a');
  });

  it('updateDial ignores an index past the dial count', () => {
    const save = vi.fn();
    const target = makePresetDeckTarget(preset(dialDeck), { ...IDENTITY_GRID, dials: 2 }, 'physical', save);
    target.updateDial(0, [], 2, { label: 'x' });
    expect(save).not.toHaveBeenCalled();
  });

  it('swapDials swaps the page dials', () => {
    const save = vi.fn();
    const target = makePresetDeckTarget(preset(dialDeck), { ...IDENTITY_GRID, dials: 2 }, 'physical', save);
    target.swapDials(0, [], 0, 1);
    expect((save.mock.calls[0][0] as DeckConfig).pages[0].dials).toEqual([{ label: 'd1' }, { label: 'd0' }]);
  });

  it('a dial write on an overflow chunk lands on the authored page', () => {
    const save = vi.fn();
    const slots: DeckSlot[] = Array.from({ length: 5 }, (_, i) => ({ label: String(i) }));
    const target = makePresetDeckTarget(preset({ pages: [{ slots, dials: [{ label: 'd0' }] }] }, 5, 1), { cols: 3, rows: 1, dials: 1 }, 'physical', save);
    expect(target.config.pages.length).toBeGreaterThan(1);
    expect(target.config.pages[1].dials).toEqual([{ label: 'd0' }]);
    target.updateDial(1, [], 0, { label: 'D' });
    expect((save.mock.calls[0][0] as DeckConfig).pages[0].dials).toEqual([{ label: 'D' }]);
  });

  it('a folder dial write targets the authored folder', () => {
    const save = vi.fn();
    const deck: DeckConfig = { pages: [{ slots: [{ folder: { slots: [] } }], dials: [{ label: 'd0' }] }] };
    const target = makePresetDeckTarget(preset(deck), { ...IDENTITY_GRID, dials: 1 }, 'physical', save);
    target.updateDial(0, [0], 0, { label: 'F' });
    expect((save.mock.calls[0][0] as DeckConfig).pages[0].slots[0].folder?.dials).toEqual([{ label: 'F' }]);
  });

  it('slot edits through the target never drop the dials', () => {
    const save = vi.fn();
    const target = makePresetDeckTarget(preset(dialDeck), { ...IDENTITY_GRID, dials: 2 }, 'physical', save);
    target.updateSlot(0, [], 0, { label: 'b' });
    expect((save.mock.calls[0][0] as DeckConfig).pages[0].dials).toEqual(dialDeck.pages[0].dials);
  });

  it('a widget target saving a slot edit or a page add keeps the preset\'s dials', () => {
    const save = vi.fn();
    const target = makePresetDeckTarget(preset(dialDeck), IDENTITY_GRID, 'widget', save);
    target.updateSlot(0, [], 0, { label: 'w' });
    expect((save.mock.calls[0][0] as DeckConfig).pages[0].dials).toEqual(dialDeck.pages[0].dials);
    target.addPage();
    expect((save.mock.calls[1][0] as DeckConfig).pages[0].dials).toEqual(dialDeck.pages[0].dials);
  });

  it('with shared dials, a dial edit lands on every page and Add page copies them; per page keeps edits on their page', () => {
    const deck: DeckConfig = { pages: [{ slots: [{ label: 'a' }], dials: [{ action: { type: 'volume' } }] }, { slots: [{ label: 'b' }], dials: [{ action: { type: 'volume' } }] }] };
    const save = vi.fn();
    const target = makePresetDeckTarget(preset(deck), { ...IDENTITY_GRID, dials: 2 }, 'physical', save);
    expect(target.dialsShared).toBe(true);
    target.updateDial(1, [], 1, { action: { type: 'page' } });
    const edited = save.mock.calls[0][0] as DeckConfig;
    expect(edited.pages[0].dials).toEqual(edited.pages[1].dials);
    expect(edited.pages[0].dials?.[1]).toEqual({ action: { type: 'page' } });
    target.addPage();
    expect((save.mock.calls[1][0] as DeckConfig).pages[2].dials).toEqual(deck.pages[0].dials);

    const perPage = { ...deck, dialsPerPage: true };
    const perSave = vi.fn();
    const perTarget = makePresetDeckTarget(preset(perPage), { ...IDENTITY_GRID, dials: 2 }, 'physical', perSave);
    expect(perTarget.dialsShared).toBe(false);
    perTarget.updateDial(1, [], 1, { action: { type: 'page' } });
    expect((perSave.mock.calls[0][0] as DeckConfig).pages[0].dials).toEqual(deck.pages[0].dials);
    perTarget.addPage();
    expect((perSave.mock.calls[1][0] as DeckConfig).pages[2]).toEqual({ slots: [] });
  });

  it('the first per-page dial write saves the choice, so the deck stays per page once its pages match', () => {
    const deck: DeckConfig = { pages: [{ slots: [{ label: 'a' }], dials: [{ action: { type: 'volume' } }] }, { slots: [{ label: 'b' }] }] };
    const save = vi.fn();
    makePresetDeckTarget(preset(deck), { ...IDENTITY_GRID, dials: 2 }, 'physical', save).updateDial(1, [], 0, { action: { type: 'volume' } });
    const next = save.mock.calls[0][0] as DeckConfig;
    expect(next.dialsPerPage).toBe(true);
    expect(dialsShared(next)).toBe(false);
  });

  it('a widget adding a page to a shared dial deck carries the dials, and removing a shared page counts only its kept dials', () => {
    const deck: DeckConfig = { pages: [{ slots: [{ label: 'a' }], dials: [{ action: { type: 'page' } }] }], dialsPerPage: false };
    const save = vi.fn();
    makePresetDeckTarget(preset(deck), IDENTITY_GRID, 'widget', save).addPage();
    expect((save.mock.calls[0][0] as DeckConfig).pages[1].dials).toEqual([{ action: { type: 'page' } }]);
    const two: DeckConfig = { pages: [deck.pages[0], { slots: [], dials: [{ action: { type: 'page' } }], keptDials: [{ action: { type: 'volume' } }] }], dialsPerPage: false };
    expect(makePresetDeckTarget(preset(two), { ...IDENTITY_GRID, dials: 2 }, 'physical', vi.fn()).removePageKeyCount(1)).toBe(1);
  });

  it('setDialsShared saves the switch, and a widget never shares dials', () => {
    const deck: DeckConfig = { pages: [{ slots: [], dials: [{ action: { type: 'volume' } }] }, { slots: [] }] };
    const save = vi.fn();
    const target = makePresetDeckTarget(preset(deck), { ...IDENTITY_GRID, dials: 2 }, 'physical', save);
    expect(target.dialsShared).toBe(false);
    target.setDialsShared(true);
    const next = save.mock.calls[0][0] as DeckConfig;
    expect(next.dialsPerPage).toBe(false);
    expect(next.pages[1]).toEqual({ slots: [], dials: [{ action: { type: 'volume' } }], keptDials: [] });
    const widget = makePresetDeckTarget(preset(deck), IDENTITY_GRID, 'widget', vi.fn());
    expect(widget.dialsShared).toBe(false);
  });

  it('removePageKeyCount counts the page\'s configured dials when each page has its own', () => {
    const target = makePresetDeckTarget(preset({ pages: [{ slots: [{ label: 'a' }], dials: [{ label: 'd' }, {}] }], dialsPerPage: true }), { ...IDENTITY_GRID, dials: 2 }, 'physical', vi.fn());
    expect(target.removePageKeyCount(0)).toBe(2);
  });
});

describe('makePresetDeckTarget - hotkey tags ride along with the slot', () => {
  const deck: DeckConfig = {
    pages: [{ slots: [{ hotkeyTag: 'a', action: { type: 'text', text: 'a' } }, { action: { type: 'text', text: 'b' } }, {}] }],
  };

  it('exposes the preset id for the hotkey field', () => {
    expect(makePresetDeckTarget(preset(deck), IDENTITY_GRID, 'physical', vi.fn()).presetId).toBe('p1');
  });

  it('keeps the tag on the slot when two keys swap, so the binding follows it', () => {
    const save = vi.fn();
    const target = makePresetDeckTarget(preset(deck), IDENTITY_GRID, 'physical', save);
    target.swapSlots(0, [], 0, 1);
    const saved = save.mock.calls[0][0] as DeckConfig;
    expect(saved.pages[0].slots[1].hotkeyTag).toBe('a');
    expect(saved.pages[0].slots[0].hotkeyTag).toBeUndefined();
  });

  it('writes a tag set on a slot through updateSlot', () => {
    const save = vi.fn();
    const target = makePresetDeckTarget(preset(deck), IDENTITY_GRID, 'physical', save);
    target.updateSlot(0, [], 1, { ...deck.pages[0].slots[1], hotkeyTag: 'new' });
    expect((save.mock.calls[0][0] as DeckConfig).pages[0].slots[1].hotkeyTag).toBe('new');
  });
});

describe('makePresetDeckTarget - multi-page nav keys (NEX-629)', () => {
  const twoPages = () => preset({ pages: [{ slots: [{ label: 'a' }] }, { slots: [{ label: 'b' }] }] }, 4, 1);

  it('fits auto next/prev onto both authored pages of an identity-grid deck', () => {
    const target = makePresetDeckTarget(twoPages(), { cols: 4, rows: 1 }, 'widget', vi.fn());
    expect(target.config.pages[0].slots[3].auto).toBe(true);
    expect(target.config.pages[1].slots[0].auto).toBe(true);
  });

  it('updateSlot on an auto nav key is a no-op and an authored key still maps back to its authored page', () => {
    const save = vi.fn();
    const target = makePresetDeckTarget(twoPages(), { cols: 4, rows: 1 }, 'widget', save);
    target.updateSlot(0, [], 3, { label: 'nope' });
    target.updateSlot(1, [], 0, { label: 'nope' });
    expect(save).not.toHaveBeenCalled();
    target.updateSlot(1, [], 1, { label: 'B2' });
    const next = save.mock.calls[0][0] as DeckConfig;
    expect(next.pages[1].slots[0].label).toBe('B2');
    expect(JSON.stringify(next)).not.toContain('auto');
  });
});

describe('makePresetDeckTarget - page add/remove/goto on a re-chunking deck (NEX-629)', () => {
  const GRID = { cols: 4, rows: 1 };
  const full = () => Array.from({ length: 4 }, (_, i) => ({ label: `k${i}` }));

  it('addPage returns the fitted index of the NEW page, not the old fitted count', () => {
    const save = vi.fn();
    const target = makePresetDeckTarget(preset({ pages: [{ slots: full() }] }, 4, 1), GRID, 'widget', save);
    expect(target.config.pages).toHaveLength(1);
    // The full page re-chunks to two fitted pages once a neighbour exists, so the new page is fitted page 2.
    expect(target.addPage()).toBe(2);
    expect((save.mock.calls[0][0] as DeckConfig).pages).toHaveLength(2);
  });

  it('addPage is a no-op returning -1 at the authored-page cap', () => {
    const save = vi.fn();
    const pages = Array.from({ length: 10 }, () => ({ slots: [{ label: 'x' }] }));
    const target = makePresetDeckTarget(preset({ pages }, 4, 1), GRID, 'widget', save);
    expect(target.addPage()).toBe(-1);
    expect(save).not.toHaveBeenCalled();
  });

  it('removePage picks the page from the NEW layout and clamps to its end', () => {
    const save = vi.fn();
    const target = makePresetDeckTarget(preset({ pages: [{ slots: full() }, { slots: [{ label: 'x' }] }] }, 4, 1), GRID, 'widget', save);
    expect(target.config.pages).toHaveLength(3);
    // Removing the last authored page leaves one page that no longer chunks.
    expect(target.removePage(2)).toBe(0);
  });

  it('removing the first authored page selects the FIRST chunk of the new first page', () => {
    const save = vi.fn();
    // New first page (old page 1) is full and chunks; its last chunk must not be picked.
    const target = makePresetDeckTarget(preset({ pages: [{ slots: [{ label: 'x' }] }, { slots: full() }, { slots: [{ label: 'y' }] }] }, 4, 1), GRID, 'widget', save);
    expect(target.removePage(0)).toBe(0);
  });

  it('exposes the fitted first-chunk index of every authored page', () => {
    const target = makePresetDeckTarget(preset({ pages: [{ slots: full() }, { slots: [{ label: 'x' }] }, { slots: [] }] }, 4, 1), GRID, 'widget', vi.fn());
    expect(target.authoredPageStarts).toEqual([0, 2, 3]);
  });

  it('a goto key shows the fitted page index but saves the AUTHORED page index', () => {
    const save = vi.fn();
    const deck: DeckConfig = { pages: [{ slots: full() }, { slots: [{ action: { type: 'page', op: 'goto', target: 1 } }] }] };
    const target = makePresetDeckTarget(preset(deck, 4, 1), GRID, 'widget', save);
    // Fitted page 2 = [auto prev, goto, ...]; authored page 1 now starts at fitted page 2.
    const shown = target.config.pages[2].slots[1];
    expect(shown.action).toEqual({ type: 'page', op: 'goto', target: 2 });
    target.updateSlot(2, [], 1, { ...shown, label: 'renamed' });
    const next = save.mock.calls[0][0] as DeckConfig;
    expect(next.pages[1].slots[0].action).toEqual({ type: 'page', op: 'goto', target: 1 });
    expect(next.pages[1].slots[0].label).toBe('renamed');
    expect(deck.pages[1].slots[0].action).toEqual({ type: 'page', op: 'goto', target: 1 });
  });
});

describe('one key per panel page', () => {
  const goto = (pageId: string, deviceId?: string): DeckSlot => ({ action: { type: 'panelPage', op: 'goto', pageId, ...(deviceId ? { deviceId } : {}) } });
  const pageOf = (s: DeckSlot | undefined) => (s?.action as { pageId?: string } | undefined)?.pageId;
  const edit = (deck: DeckConfig) => {
    const save = vi.fn();
    return { target: makePresetDeckTarget(preset(deck), IDENTITY_GRID, 'widget', save), saved: () => save.mock.lastCall![0] as DeckConfig };
  };

  it('a plain write onto a page another key goes to leaves the written key without a page', () => {
    const { target, saved } = edit({ pages: [{ slots: [goto('a'), goto('b')] }] });
    target.updateSlot(0, [], 0, goto('b'));
    expect(saved().pages[0].slots.slice(0, 2).map(pageOf)).toEqual(['', 'b']);
  });

  it('a write onto the same page on another panel, or a step key, is left alone', () => {
    const { target, saved } = edit({ pages: [{ slots: [goto('a'), goto('b')] }] });
    target.updateSlot(0, [], 0, goto('b', 'other-panel'));
    expect(saved().pages[0].slots.slice(0, 2).map(pageOf)).toEqual(['b', 'b']);
  });

  it('a swap reaches a key inside a folder on another page', () => {
    const { target, saved } = edit({ pages: [{ slots: [goto('a')] }, { slots: [{ folder: { slots: [goto('b')] } }] }] });
    target.swapPanelPage(0, [], 0, goto('b'));
    expect(pageOf(saved().pages[0].slots[0])).toBe('b');
    expect(pageOf(saved().pages[1].slots[0].folder!.slots[0])).toBe('a');
  });

  it('a swap hands the other key this key\'s previous target, panel included', () => {
    const { target, saved } = edit({ pages: [{ slots: [goto('a', 'other-panel'), goto('b')] }] });
    target.swapPanelPage(0, [], 0, goto('b'));
    expect(saved().pages[0].slots.slice(0, 2)).toEqual([goto('b'), goto('a', 'other-panel')]);
  });

  it('a key naming the panel showing the Deck and a key naming none go to the same page', () => {
    const { target, saved } = edit({ pages: [{ slots: [goto('a'), goto('b', 'this-panel')] }] });
    target.swapPanelPage(0, [], 0, goto('b'), 'this-panel');
    expect(saved().pages[0].slots.slice(0, 2)).toEqual([goto('b'), goto('a')]);
  });
});
