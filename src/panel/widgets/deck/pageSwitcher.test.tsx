import { render, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

const executeDeckAction = vi.fn();
vi.mock('./deckExecutor', async importOriginal => {
  const actual = await importOriginal<typeof import('./deckExecutor')>();
  return { ...actual, executeDeckAction: (...a: unknown[]) => executeDeckAction(...a) };
});
vi.mock('./useDeckState', () => ({ useDeckLiveState: () => ({ isOn: () => undefined }) }));
vi.mock('../common/AppPicker', () => ({ useAppIcon: () => null, AppPicker: () => null }));
vi.mock('../../../hooks/useProcessIcon', () => ({ useProcessIcon: () => null }));
vi.mock('./useDeckImage', () => ({ useDeckImage: () => ({ url: null, isVideo: false }) }));

const mockUseDeckInstance = vi.fn();
vi.mock('./useDeckInstance', () => ({ useDeckInstance: (...args: unknown[]) => mockUseDeckInstance(...args) }));
vi.mock('./useRecentApps', () => ({
  useRecentApps: () => ({ apps: [], focusedProcessKey: undefined, excluded: [], loaded: true, setExcluded: vi.fn(), clear: vi.fn(), activate: vi.fn() }),
}));

import { DeckWidget } from './DeckWidget';
import { buildPageSwitcherView, countPageSwitcherExtraKeys, switcherPageForActivePage } from './pageSwitcherView';
import { PanelPagesProvider, type PanelPagesContextValue } from '../../engine/PanelPagesContext';
import { PanelRestrictedProvider } from '../../engine/PanelRestrictedContext';
import { innerGridForSize } from './deckLayout';
import type { PanelPage, PanelWidget } from '../../types';
import type { DeckConfig, DeckPage, DeckSlot } from './types';

function deckWidget(size: PanelWidget['size'] = '4x1'): PanelWidget {
  return { id: 'deck-1', type: 'deck', size, col: 2, row: 2, config: {} };
}

function makePages(): PanelPage[] {
  return [
    { id: 'page-perf', label: 'Performance', icon: { kind: 'lucide', value: 'Gauge' }, widgets: [] },
    { id: 'page-home', label: 'Home', icon: { kind: 'lucide', value: 'Home' }, widgets: [] },
    { id: 'page-calc', label: 'Calculator', icon: { kind: 'lucide', value: 'Calculator' }, widgets: [] },
  ];
}

function makePanelPagesContext(overrides: Partial<PanelPagesContextValue> = {}): PanelPagesContextValue {
  return {
    deviceId: 'panel-lmk100',
    pages: makePages(),
    activePageId: 'page-perf',
    goToPageId: vi.fn(),
    stepPage: vi.fn(),
    setPageIcon: vi.fn(),
    reorderPages: vi.fn(),
    ...overrides,
  };
}

function mockPageSwitcher(extraSlots: DeckSlot[] = [], size: PanelWidget['size'] = '4x1') {
  const { cols, rows } = innerGridForSize(size);
  const psConfig: DeckConfig = { pages: [{ slots: extraSlots }] };
  mockUseDeckInstance.mockReturnValue({
    instance: { mode: 'pageSwitcher', activePresetId: 'p1', pageSwitcherDeck: psConfig },
    preset: { id: 'p1', name: 'Essentials', cols, rows, pageCount: 1, deck: { pages: [{ slots: [] }] } },
    presets: [],
    target: null,
    pageSwitcherTarget: {
      kind: 'widget',
      cols,
      rows,
      keyCount: cols * rows,
      config: psConfig,
      updateSlot: vi.fn(),
      swapSlots: vi.fn(),
      dialCount: 0,
      updateDial: vi.fn(),
      swapDials: vi.fn(),
      addPage: () => -1,
      authoredPageStarts: [0],
      removePage: (p: number) => p,
      removePageKeyCount: () => 0,
      authoredPageCount: 1,
      setTitleDefault: vi.fn(),
    },
    loaded: true,
    error: false,
    retry: vi.fn(),
    setMode: vi.fn(),
    activate: vi.fn(),
    createPreset: vi.fn(),
    renamePreset: vi.fn(),
    deletePreset: vi.fn(),
    canUndo: false,
    canRedo: false,
    undo: vi.fn(),
    redo: vi.fn(),
    reset: vi.fn(),
    endEditBurst: vi.fn(),
  });
}

function mockCustomDeck(pages: DeckPage[], size: PanelWidget['size'] = '4x1') {
  const { cols, rows } = innerGridForSize(size);
  mockUseDeckInstance.mockReturnValue({
    instance: { mode: 'custom', activePresetId: 'p1' },
    preset: { id: 'p1', name: 'Custom', cols, rows, pageCount: pages.length, deck: { pages } },
    presets: [],
    target: null,
    pageSwitcherTarget: null,
    loaded: true,
    error: false,
    retry: vi.fn(),
    setMode: vi.fn(),
    activate: vi.fn(),
    createPreset: vi.fn(),
    renamePreset: vi.fn(),
    deletePreset: vi.fn(),
    canUndo: false,
    canRedo: false,
    undo: vi.fn(),
    redo: vi.fn(),
    reset: vi.fn(),
    endEditBurst: vi.fn(),
  });
}

describe('buildPageSwitcherView', () => {
  it('fills one key per page in order and keeps remaining keys free for normal actions', () => {
    const pages = makePages();
    const extra: DeckSlot[] = [{ label: 'HYTE', action: { type: 'openUrl', url: 'https://hyte.com' } }];
    const view = buildPageSwitcherView(pages, 'page-home', extra, 4, 1);

    expect(view).toHaveLength(1);
    expect(view[0].map(k => k.kind)).toEqual(['page', 'page', 'page', 'extra']);
    expect(view[0][0]).toMatchObject({ kind: 'page', active: false, page: { id: 'page-perf' } });
    expect(view[0][1]).toMatchObject({ kind: 'page', active: true, page: { id: 'page-home' } });
    expect(view[0][2]).toMatchObject({ kind: 'page', active: false, page: { id: 'page-calc' } });
    expect(view[0][3]).toMatchObject({ kind: 'extra', extraIndex: 0, slot: extra[0] });
    expect(countPageSwitcherExtraKeys(view)).toBe(1);
  });

  it('paginates with navNext/navPrev on overflow and puts leftover extra keys on the last page', () => {
    const fivePages: PanelPage[] = [1, 2, 3, 4, 5].map(n => ({ id: `p${n}`, widgets: [] }));
    const extra: DeckSlot[] = [{ label: 'Bonus', action: { type: 'openUrl', url: 'https://example.com' } }];
    const view = buildPageSwitcherView(fivePages, 'p5', extra, 4, 1);

    expect(view).toHaveLength(2);
    expect(view[0].map(k => k.kind)).toEqual(['page', 'page', 'page', 'navNext']);
    expect(view[1].map(k => k.kind)).toEqual(['navPrev', 'page', 'page', 'extra']);
    expect(switcherPageForActivePage(view, 'p2')).toBe(0);
    expect(switcherPageForActivePage(view, 'p5')).toBe(1);
    expect(countPageSwitcherExtraKeys(view)).toBe(1);
  });
});

describe('DeckWidget page-switcher mode', () => {
  beforeEach(() => {
    executeDeckAction.mockClear();
    mockUseDeckInstance.mockReset();
  });

  it('fills itself from panel pages, jumps on tap, follows active page on swipe, and fires normal extra keys', () => {
    const extraAction = { type: 'openUrl' as const, url: 'https://hyte.com' };
    mockPageSwitcher([{ label: 'H', color: '#f97316', action: extraAction }], '4x1');
    const ctx = makePanelPagesContext({ activePageId: 'page-perf' });

    const { container, rerender } = render(
      <PanelPagesProvider value={ctx}>
        <DeckWidget widget={deckWidget('4x1')} deviceId="panel-lmk100" />
      </PanelPagesProvider>,
    );

    const cells = () => Array.from(container.querySelectorAll('[data-deck-slot-index]'));
    expect(cells()).toHaveLength(4);
    expect(cells()[0].getAttribute('data-slot-state')).toBe('page-active');
    expect(cells()[1].getAttribute('data-slot-state')).toBe('page-inactive');
    expect(cells()[2].getAttribute('data-slot-state')).toBe('page-inactive');
    // Normal extra key keeps its own styling (no page slot state).
    expect(cells()[3].getAttribute('data-slot-state')).toBeNull();

    // Tap key 3 -> jumps directly from page 1 to page 3.
    fireEvent.click(cells()[2]);
    expect(ctx.goToPageId).toHaveBeenCalledWith('page-calc');

    // Tap key 4 -> fires the normal extra action.
    fireEvent.click(cells()[3]);
    expect(executeDeckAction).toHaveBeenCalledWith(extraAction);

    // Simulate a swipe changing activePageId to page-home -> selected state follows automatically.
    rerender(
      <PanelPagesProvider value={{ ...ctx, activePageId: 'page-home' }}>
        <DeckWidget widget={deckWidget('4x1')} deviceId="panel-lmk100" />
      </PanelPagesProvider>,
    );
    expect(cells()[0].getAttribute('data-slot-state')).toBe('page-inactive');
    expect(cells()[1].getAttribute('data-slot-state')).toBe('page-active');
    expect(cells()[1].getAttribute('aria-current')).toBe('page');
    expect(cells()[2].getAttribute('data-slot-state')).toBe('page-inactive');
  });

  it('follows page additions, removals, and reorders automatically', () => {
    mockPageSwitcher([], '4x1');
    const ctx = makePanelPagesContext({ activePageId: 'page-calc' });

    const { container, rerender } = render(
      <PanelPagesProvider value={ctx}>
        <DeckWidget widget={deckWidget('4x1')} deviceId="panel-lmk100" />
      </PanelPagesProvider>,
    );

    // Reorder: move page-calc to first position.
    const reordered: PanelPage[] = [ctx.pages[2], ctx.pages[0], ctx.pages[1]];
    rerender(
      <PanelPagesProvider value={{ ...ctx, pages: reordered, activePageId: 'page-calc' }}>
        <DeckWidget widget={deckWidget('4x1')} deviceId="panel-lmk100" />
      </PanelPagesProvider>,
    );

    const cells = Array.from(container.querySelectorAll('[data-deck-slot-index]'));
    expect(cells[0].getAttribute('data-slot-state')).toBe('page-active');
    expect(cells[0].getAttribute('aria-label')).toBe('Calculator');
    expect(cells[1].getAttribute('aria-label')).toBe('Performance');

    // Remove a page -> 2 page keys + 2 extra slots.
    rerender(
      <PanelPagesProvider value={{ ...ctx, pages: reordered.slice(0, 2), activePageId: 'page-calc' }}>
        <DeckWidget widget={deckWidget('4x1')} deviceId="panel-lmk100" />
      </PanelPagesProvider>,
    );
    const afterRemove = Array.from(container.querySelectorAll('[data-deck-slot-index]'));
    expect(afterRemove[0].getAttribute('data-slot-state')).toBe('page-active');
    expect(afterRemove[1].getAttribute('data-slot-state')).toBe('page-inactive');
    expect(afterRemove[2].getAttribute('data-slot-state')).toBeNull();
    expect(afterRemove[3].getAttribute('data-slot-state')).toBeNull();
  });

  it('auto-follows overflow switcher page on swipe and keeps working in Restricted mode', () => {
    mockPageSwitcher([], '4x1');
    const fivePages: PanelPage[] = [1, 2, 3, 4, 5].map(n => ({ id: `p${n}`, label: `Page ${n}`, widgets: [] }));
    const ctx = makePanelPagesContext({ pages: fivePages, activePageId: 'p1' });

    const { container, rerender } = render(
      <PanelRestrictedProvider value={true}>
        <PanelPagesProvider value={ctx}>
          <DeckWidget widget={deckWidget('4x1')} deviceId="panel-lmk100" />
        </PanelPagesProvider>
      </PanelRestrictedProvider>,
    );

    expect(container.querySelector('[data-deck-page]')?.getAttribute('data-deck-page')).toBe('0');
    // Swipe to p5 (on switcher page 1) -> switcher flips to page 1 and marks p5 active.
    rerender(
      <PanelRestrictedProvider value={true}>
        <PanelPagesProvider value={{ ...ctx, activePageId: 'p5' }}>
          <DeckWidget widget={deckWidget('4x1')} deviceId="panel-lmk100" />
        </PanelPagesProvider>
      </PanelRestrictedProvider>,
    );
    expect(container.querySelector('[data-deck-page]')?.getAttribute('data-deck-page')).toBe('1');
    const p4Cell = container.querySelector('[data-deck-slot-index="1"]')!;
    fireEvent.click(p4Cell);
    expect(ctx.goToPageId).toHaveBeenCalledWith('p4');
  });
});

describe('DeckWidget custom panelPage action', () => {
  beforeEach(() => {
    executeDeckAction.mockClear();
    mockUseDeckInstance.mockReset();
  });

  it('keeps stable page identity after reordering, tracks selected state on swipe, and flags deleted pages', () => {
    mockCustomDeck([{
      slots: [
        { action: { type: 'panelPage', op: 'goto', pageId: 'page-perf' } },
        { action: { type: 'panelPage', op: 'goto', pageId: 'page-calc' } },
        { action: { type: 'panelPage', op: 'prev' } },
        { action: { type: 'panelPage', op: 'next' } },
      ],
    }], '4x1');

    const ctx = makePanelPagesContext({ activePageId: 'page-perf' });
    const { container, rerender } = render(
      <PanelPagesProvider value={ctx}>
        <DeckWidget widget={deckWidget('4x1')} deviceId="panel-lmk100" />
      </PanelPagesProvider>,
    );

    const cells = () => Array.from(container.querySelectorAll('[data-deck-slot-index]'));
    expect(cells()[0].getAttribute('data-slot-state')).toBe('page-active');
    expect(cells()[1].getAttribute('data-slot-state')).toBe('page-inactive');

    // Reorder pages (move page-calc to index 0) and swipe to page-calc: slot 1 now lights up active.
    const reordered: PanelPage[] = [ctx.pages[2], ctx.pages[1], ctx.pages[0]];
    rerender(
      <PanelPagesProvider value={{ ...ctx, pages: reordered, activePageId: 'page-calc' }}>
        <DeckWidget widget={deckWidget('4x1')} deviceId="panel-lmk100" />
      </PanelPagesProvider>,
    );
    expect(cells()[0].getAttribute('data-slot-state')).toBe('page-inactive');
    expect(cells()[1].getAttribute('data-slot-state')).toBe('page-active');

    // Tapping slot 0 still targets page-perf by stable ID even though it moved to index 2.
    fireEvent.click(cells()[0]);
    expect(ctx.goToPageId).toHaveBeenCalledWith('page-perf');

    // Prev / Next step pages.
    fireEvent.click(cells()[2]);
    expect(ctx.stepPage).toHaveBeenCalledWith(-1);
    fireEvent.click(cells()[3]);
    expect(ctx.stepPage).toHaveBeenCalledWith(1);

    // Delete page-calc -> slot 1 clearly shows page-missing and does nothing on tap.
    (ctx.goToPageId as ReturnType<typeof vi.fn>).mockClear();
    rerender(
      <PanelPagesProvider value={{ ...ctx, pages: [ctx.pages[0], ctx.pages[1]], activePageId: 'page-perf' }}>
        <DeckWidget widget={deckWidget('4x1')} deviceId="panel-lmk100" />
      </PanelPagesProvider>,
    );
    expect(cells()[1].getAttribute('data-slot-state')).toBe('page-missing');
    fireEvent.click(cells()[1]);
    expect(ctx.goToPageId).not.toHaveBeenCalled();
    expect(executeDeckAction).not.toHaveBeenCalled();
  });

  it('dispatches cross-panel panelPage actions via executeDeckAction', () => {
    const remoteAction = { type: 'panelPage' as const, op: 'goto' as const, deviceId: 'other-panel', pageId: 'p9' };
    mockCustomDeck([{ slots: [{ action: remoteAction }] }], '4x1');

    const ctx = makePanelPagesContext();
    const { container } = render(
      <PanelPagesProvider value={ctx}>
        <DeckWidget widget={deckWidget('4x1')} deviceId="panel-lmk100" />
      </PanelPagesProvider>,
    );

    fireEvent.click(container.querySelector('[data-deck-slot-index="0"]')!);
    expect(ctx.goToPageId).not.toHaveBeenCalled();
    expect(executeDeckAction).toHaveBeenCalledWith(remoteAction);
  });
});
