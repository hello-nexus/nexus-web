import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import type { ClipboardHistoryItem, ClipboardHistoryPayload } from '../../../api/clipboardHistory';

const fetchService = vi.fn();
const authFetchWithStatus = vi.fn();
const putService = vi.fn();
const deleteService = vi.fn();
const fetchServiceBlob = vi.fn();
vi.mock('../../../api/service', () => ({
  fetchService: (...a: unknown[]) => fetchService(...a),
  authFetchWithStatus: (...a: unknown[]) => authFetchWithStatus(...a),
  putService: (...a: unknown[]) => putService(...a),
  deleteService: (...a: unknown[]) => deleteService(...a),
  fetchServiceBlob: (...a: unknown[]) => fetchServiceBlob(...a),
}));

import { ClipboardWidget } from './ClipboardWidget';
import { MultiplexContext, type MultiplexContextValue } from '../../../hooks/useMultiplexSocket';
import type { PanelWidget } from '../../types';

const widget: PanelWidget = { id: 'w1', type: 'clipboard', size: '4x4', col: 0, row: 0 };

function answer(status: number, body: unknown) {
  return { response: new Response(JSON.stringify(body), { status }), status };
}

const NOW = Date.now();
const ago = (ms: number) => new Date(NOW - ms).toISOString();

const textItem: ClipboardHistoryItem = { id: 'a', kind: 'text', copiedAt: ago(60_000), text: 'hello world', available: true };
const imageItem: ClipboardHistoryItem = {
  id: 'b', kind: 'image', copiedAt: ago(120_000), available: true, image: { width: 800, height: 600, tooLarge: false },
};
const filesItem: ClipboardHistoryItem = {
  id: 'c', kind: 'files', copiedAt: ago(180_000), available: true,
  files: [{ name: 'a.pdf', path: '/a.pdf', exists: true }, { name: 'b.pdf', path: '/b.pdf', exists: true }],
};
const missingItem: ClipboardHistoryItem = {
  id: 'd', kind: 'files', copiedAt: ago(240_000), available: false,
  files: [{ name: 'gone.zip', path: '/gone.zip', exists: false }],
};

function payload(items: ClipboardHistoryItem[], extra: Partial<ClipboardHistoryPayload> = {}): ClipboardHistoryPayload {
  return { supported: true, paused: false, items, ...extra };
}

let topicListener: ((data: unknown) => void) | null = null;
const multiplex = {
  subscribe: (topic: string, cb: (data: unknown) => void) => { if (topic === 'clipboard-history') topicListener = cb; },
  unsubscribe: () => { topicListener = null; },
  connected: true,
  transport: 'lan',
  remoteDisabled: false,
} as unknown as MultiplexContextValue;

function Wrap({ children }: { children: ReactNode }) {
  return <MultiplexContext.Provider value={multiplex}>{children}</MultiplexContext.Provider>;
}

async function renderWidget(initial: ClipboardHistoryPayload | null) {
  fetchService.mockResolvedValue(initial);
  render(<Wrap><ClipboardWidget widget={widget} /></Wrap>);
  await act(async () => {});
}

function rowOf(text: string): HTMLElement {
  return screen.getByText(text).closest('li') as HTMLElement;
}

describe('ClipboardWidget', () => {
  beforeEach(() => {
    topicListener = null;
    fetchService.mockReset();
    authFetchWithStatus.mockReset();
    putService.mockReset();
    deleteService.mockReset();
    fetchServiceBlob.mockReset().mockResolvedValue(null);
  });

  it('loads the history and renders each kind in service order', async () => {
    await renderWidget(payload([filesItem, textItem, imageItem]));
    expect(fetchService).toHaveBeenCalledWith('/clipboard/history');
    expect(screen.getByText('hello world')).toBeTruthy();
    expect(screen.getByText('panel.widget.clipboard.image')).toBeTruthy();
    expect(screen.getByText('panel.widget.clipboard.filesMore')).toBeTruthy();
    const order = screen.getAllByRole('listitem').map(li => li.textContent ?? '');
    expect(order[0]).toContain('panel.widget.clipboard.filesMore');
    expect(order[1]).toContain('hello world');
  });

  it('adds a second line only where it says more than the main line', async () => {
    await renderWidget(payload([filesItem, textItem, imageItem]));
    expect(within(rowOf('panel.widget.clipboard.filesMore')).getByText('panel.widget.clipboard.detail.files.other')).toBeTruthy();
    expect(within(rowOf('panel.widget.clipboard.image')).getByText('panel.widget.clipboard.imageDimensions')).toBeTruthy();
    expect(rowOf('hello world').textContent).not.toContain('panel.widget.clipboard.detail');
  });

  it('puts the status ahead of the detail on the second line', async () => {
    const gone: ClipboardHistoryItem = { ...filesItem, id: 'e', available: false, files: [...filesItem.files!, { name: 'gone.zip', path: '/gone.zip', exists: false }] };
    await renderWidget(payload([gone]));
    const reason = screen.getByText('panel.widget.clipboard.unavailable.files');
    const detail = screen.getByText('panel.widget.clipboard.detail.files.other');
    expect(reason.parentElement).toBe(detail.parentElement);
    expect(reason.compareDocumentPosition(detail) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows the not-supported state with no controls', async () => {
    await renderWidget(payload([], { supported: false }));
    expect(screen.getByText('panel.widget.clipboard.notSupported')).toBeTruthy();
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('shows the empty state', async () => {
    await renderWidget(payload([]));
    expect(screen.getByText('panel.widget.clipboard.empty')).toBeTruthy();
  });

  it('shows a load failure when the first fetch returns nothing', async () => {
    await renderWidget(null);
    expect(screen.getByText('panel.widget.clipboard.loadFailed')).toBeTruthy();
  });

  it('renders an unavailable row dimmed with its reason and never copies it', async () => {
    await renderWidget(payload([missingItem]));
    const row = rowOf('gone.zip');
    expect(row.getAttribute('data-unavailable')).toBe('true');
    expect(within(row).getByText('panel.widget.clipboard.unavailable.files')).toBeTruthy();
    fireEvent.click(within(row).getAllByRole('button')[0]);
    expect(authFetchWithStatus).not.toHaveBeenCalled();
  });

  it('copies on tap, confirms inline and adopts the answer', async () => {
    authFetchWithStatus.mockResolvedValue(answer(200, payload([imageItem, textItem])));
    await renderWidget(payload([textItem, imageItem]));
    const row = rowOf('hello world');
    fireEvent.click(within(row).getAllByRole('button')[0]);
    await waitFor(() => expect(authFetchWithStatus).toHaveBeenCalledWith('/clipboard/history/a/copy', { method: 'POST', body: {} }));
    await waitFor(() => {
      const active = rowOf('hello world').querySelector('[data-active="true"]');
      expect(active?.textContent).toBe('panel.widget.clipboard.copied');
    });
    expect(screen.getAllByRole('listitem')[0].textContent).toContain('panel.widget.clipboard.image');
  });

  it('maps a refused copy code to its own message, never the raw msg', async () => {
    authFetchWithStatus.mockResolvedValue(answer(409, { error: 'tooLarge', msg: 'raw service text' }));
    await renderWidget(payload([textItem]));
    fireEvent.click(within(rowOf('hello world')).getAllByRole('button')[0]);
    await waitFor(() => {
      const active = rowOf('hello world').querySelector('[data-active="true"]');
      expect(active?.textContent).toBe('panel.widget.clipboard.copyError.tooLarge');
    });
    expect(screen.queryByText('raw service text')).toBeNull();
  });

  it('shows an inline error when the copy is refused', async () => {
    authFetchWithStatus.mockResolvedValue({ response: null, status: 0 });
    await renderWidget(payload([textItem]));
    fireEvent.click(within(rowOf('hello world')).getAllByRole('button')[0]);
    await waitFor(() => {
      const active = rowOf('hello world').querySelector('[data-active="true"]');
      expect(active?.textContent).toBe('panel.widget.clipboard.copyFailed');
    });
  });

  it.each([
    ['copied', answer(200, payload([textItem, imageItem]))],
    ['failed', { response: null, status: 0 }],
  ] as const)('returns every row to idle once %s clears', async (status, res) => {
    authFetchWithStatus.mockResolvedValue(res);
    await renderWidget(payload([textItem, imageItem]));
    vi.useFakeTimers();
    try {
      await act(async () => { fireEvent.click(within(rowOf('hello world')).getAllByRole('button')[0]); });
      expect(rowOf('hello world').dataset.status).toBe(status);
      await act(async () => { vi.runOnlyPendingTimers(); });
      expect(screen.getAllByRole('listitem').map(li => li.dataset.status)).toEqual(['idle', 'idle']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('removes one item', async () => {
    deleteService.mockResolvedValue(payload([imageItem]));
    await renderWidget(payload([textItem, imageItem]));
    fireEvent.click(within(rowOf('hello world')).getByLabelText('panel.widget.clipboard.remove'));
    await waitFor(() => expect(deleteService).toHaveBeenCalledWith('/clipboard/history/a'));
    await waitFor(() => expect(screen.queryByText('hello world')).toBeNull());
  });

  it('keeps the recording switch and Clear all out of the body', async () => {
    await renderWidget(payload([textItem]));
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByText('panel.widget.clipboard.clear')).toBeNull();
  });

  it('shows nothing but the rows, even while paused', async () => {
    await renderWidget(payload([textItem], { paused: true }));
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.queryByText('panel.widget.clipboard.pausedNote')).toBeNull();
  });

  it('leaves out the per-item remove button at 2x2 but still copies on tap', async () => {
    authFetchWithStatus.mockResolvedValue(answer(200, payload([textItem])));
    fetchService.mockResolvedValue(payload([textItem]));
    render(<Wrap><ClipboardWidget widget={{ ...widget, size: '2x2' }} /></Wrap>);
    await act(async () => {});
    expect(screen.queryByLabelText('panel.widget.clipboard.remove')).toBeNull();
    fireEvent.click(within(rowOf('hello world')).getAllByRole('button')[0]);
    await waitFor(() => {
      expect(rowOf('hello world').querySelector('[data-active="true"]')?.textContent).toBe('panel.widget.clipboard.copied');
    });
  });

  it('shows a failed remove on its row like a failed copy', async () => {
    deleteService.mockResolvedValue(null);
    await renderWidget(payload([textItem]));
    fireEvent.click(within(rowOf('hello world')).getByLabelText('panel.widget.clipboard.remove'));
    await waitFor(() => {
      expect(rowOf('hello world').querySelector('[data-active="true"]')?.textContent).toBe('panel.widget.clipboard.actionFailed');
    });
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });

  it.each([['2x2', 3], ['4x2', 3], ['4x4', 6], ['6x4', 6], ['4x6', 9], ['8x8', 10]] as const)(
    'shows at most the row cap at %s',
    async (size, rows) => {
      const many = Array.from({ length: 10 }, (_, n): ClipboardHistoryItem => ({
        id: `m${n}`, kind: 'text', copiedAt: ago(n * 1000), text: `item ${n}`, available: true,
      }));
      fetchService.mockResolvedValue(payload(many));
      render(<Wrap><ClipboardWidget widget={{ ...widget, size }} /></Wrap>);
      await act(async () => {});
      expect(screen.getAllByRole('listitem')).toHaveLength(rows);
      expect(screen.getByText('item 0')).toBeTruthy();
    },
  );

  it('replaces the list from a pushed frame', async () => {
    await renderWidget(payload([textItem]));
    act(() => { topicListener?.(payload([imageItem])); });
    expect(screen.queryByText('hello world')).toBeNull();
    expect(screen.getByText('panel.widget.clipboard.image')).toBeTruthy();
  });

  it('ignores a malformed frame', async () => {
    await renderWidget(payload([textItem]));
    act(() => { topicListener?.({ nope: true }); });
    expect(screen.getByText('hello world')).toBeTruthy();
  });
});
