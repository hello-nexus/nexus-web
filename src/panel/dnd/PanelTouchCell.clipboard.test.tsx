import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DndContext, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext } from '@dnd-kit/sortable';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClipboardHistoryPayload } from '../../api/clipboardHistory';
import type { PanelWidget } from '../types';

const fetchService = vi.hoisted(() => vi.fn());
const authFetchWithStatus = vi.hoisted(() => vi.fn());
const deleteService = vi.hoisted(() => vi.fn());
vi.mock('../../api/service', () => ({
  fetchService: (...a: unknown[]) => fetchService(...a),
  authFetchWithStatus: (...a: unknown[]) => authFetchWithStatus(...a),
  putService: vi.fn(),
  deleteService: (...a: unknown[]) => deleteService(...a),
  fetchServiceBlob: vi.fn().mockResolvedValue(null),
}));
// ClipboardWidget is read at render time: importing it inside the factory would cycle through the registry.
vi.mock('../widgets/registry', () => ({
  lookupApp: () => ({ Widget: ClipboardWidget, meta: { i18nKey: 'panel.widget.clipboard' } }),
}));

import { PanelTouchCell } from './PanelDragCells';
import { ClipboardWidget } from '../widgets/clipboard/ClipboardWidget';
import { PANEL_CONTEXT_MENU_TRIGGER_MS, usePanelTouchMode } from '../engine/usePanelTouchMode';

const widget: PanelWidget = { id: 'w1', type: 'clipboard', size: '4x4', col: 0, row: 0 };
const touch = { pointerType: 'touch', isPrimary: true, clientX: 10, clientY: 10 };
const history: ClipboardHistoryPayload = {
  supported: true,
  paused: false,
  items: [{ id: 'a', kind: 'text', copiedAt: new Date().toISOString(), text: 'hello world', available: true }],
};

function Harness({ onMenu }: { onMenu: (open: boolean) => void }) {
  const mode = usePanelTouchMode({ mouseLongPress: true });
  onMenu(mode.ctxMenu !== null);
  const pointerSensor = useSensor(PointerSensor, { activationConstraint: { delay: PANEL_CONTEXT_MENU_TRIGGER_MS, tolerance: 8 } });
  const sensors = useSensors(pointerSensor);
  return (
    <DndContext sensors={sensors}>
      <SortableContext items={['w1']}>
        <PanelTouchCell
          widget={widget}
          rearranging={false}
          onContextMenu={e => mode.handleContextMenu(e, widget)}
          cellPointers={mode.bindCellPointers(widget)}
        />
      </SortableContext>
    </DndContext>
  );
}

function tap(el: HTMLElement) {
  fireEvent.pointerDown(el, touch);
  fireEvent.pointerUp(el, touch);
  fireEvent.click(el, { detail: 1 });
}

describe('clipboard widget on a touch panel cell', () => {
  beforeEach(() => {
    fetchService.mockReset().mockResolvedValue(history);
    authFetchWithStatus.mockReset().mockResolvedValue({ response: new Response(JSON.stringify(history), { status: 200 }), status: 200 });
    deleteService.mockReset().mockResolvedValue({ ...history, items: [] });
  });
  afterEach(() => { vi.useRealTimers(); });

  async function setup() {
    const onMenu = vi.fn();
    render(<Harness onMenu={onMenu} />);
    await act(async () => {});
    const menuOpen = () => onMenu.mock.calls[onMenu.mock.calls.length - 1][0] as boolean;
    return { menuOpen };
  }

  it('a tap on a row copies it back to the PC through the local service, and opens no menu', async () => {
    const { menuOpen } = await setup();
    tap(screen.getByText('hello world').closest('button') as HTMLElement);
    await waitFor(() => expect(authFetchWithStatus).toHaveBeenCalledWith('/clipboard/history/a/copy', { method: 'POST', body: {} }));
    expect(authFetchWithStatus).toHaveBeenCalledTimes(1);
    expect(menuOpen()).toBe(false);
  });

  it('a tap on the remove button removes that item', async () => {
    await setup();
    tap(screen.getByLabelText('panel.widget.clipboard.remove'));
    await waitFor(() => expect(deleteService).toHaveBeenCalledWith('/clipboard/history/a'));
    expect(authFetchWithStatus).not.toHaveBeenCalled();
  });

  it('a hold on a row opens the widget menu and copies nothing', async () => {
    vi.useFakeTimers();
    const { menuOpen } = await setup();
    const row = screen.getByText('hello world').closest('button') as HTMLElement;
    fireEvent.pointerDown(row, touch);
    act(() => { vi.advanceTimersByTime(PANEL_CONTEXT_MENU_TRIGGER_MS + 10); });
    fireEvent.pointerUp(row, touch);
    fireEvent.click(row, { detail: 1 });
    act(() => { vi.runOnlyPendingTimers(); });
    expect(menuOpen()).toBe(true);
    expect(authFetchWithStatus).not.toHaveBeenCalled();
  });
});
