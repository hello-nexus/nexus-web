import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { usePageSync } from './usePageSync';
import type { PanelLayout } from '../types';

const layoutOf = (ids: string[], activePageId?: string): PanelLayout => ({
  layoutSchemaVersion: 2, surface: 'y70', pages: ids.map(id => ({ id, widgets: [] })), activePageId,
});

function mount(layout: PanelLayout) {
  return renderHook(
    (p: { layout: PanelLayout; pageDragging?: boolean }) => usePageSync({
      loaded: true, kioskBehavior: true, paginatedLayout: p.layout, layout: p.layout, setLayout: vi.fn(),
      pageCount: p.layout.pages.length + 1, pageDragging: p.pageDragging ?? false, blankPageIndex: p.layout.pages.length,
    }),
    { initialProps: { layout } },
  );
}

describe('usePageSync when the page list changes', () => {
  it('stays on the new page after a widget is dragged onto it', () => {
    const before = layoutOf(['A', 'B'], 'A');
    const { result, rerender } = mount(before);
    rerender({ layout: before, pageDragging: true });
    act(() => result.current.setActivePageIndex(2));
    rerender({ layout: layoutOf(['A', 'B', 'C'], 'A') });
    expect(result.current.activePageIndex).toBe(2);
  });

  it('a page added elsewhere does not move the panel back to a stale stored page', () => {
    const { result, rerender } = mount(layoutOf(['A', 'B'], 'A'));
    act(() => result.current.setActivePageIndex(1));
    rerender({ layout: layoutOf(['A', 'B', 'C'], 'A') });
    expect(result.current.activePageIndex).toBe(1);
  });

  it('a reorder keeps the page on screen, not the stored one', () => {
    const { result, rerender } = mount(layoutOf(['A', 'B', 'C'], 'A'));
    act(() => result.current.setActivePageIndex(1));
    rerender({ layout: layoutOf(['B', 'C', 'A'], 'A') });
    expect(result.current.activePageIndex).toBe(0);
  });

  it('a pushed page wins over a reorder that arrives with it', () => {
    const { result, rerender } = mount(layoutOf(['A', 'B', 'C'], 'A'));
    rerender({ layout: layoutOf(['C', 'B', 'A'], 'B') });
    expect(result.current.activePageIndex).toBe(1);
  });
});
