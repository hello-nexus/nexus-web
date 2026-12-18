import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import type { ClipboardHistoryItem, ClipboardHistoryPayload } from '../../../api/clipboardHistory';

const fetchService = vi.fn();
const putService = vi.fn();
const deleteService = vi.fn();
vi.mock('../../../api/service', () => ({
  fetchService: (...a: unknown[]) => fetchService(...a),
  putService: (...a: unknown[]) => putService(...a),
  deleteService: (...a: unknown[]) => deleteService(...a),
}));

import { ClipboardSettings } from './ClipboardSettings';
import { MultiplexContext, type MultiplexContextValue } from '../../../hooks/useMultiplexSocket';

const item: ClipboardHistoryItem = { id: 'a', kind: 'text', copiedAt: new Date().toISOString(), text: 'hi', available: true };
const payload = (items: ClipboardHistoryItem[], extra: Partial<ClipboardHistoryPayload> = {}): ClipboardHistoryPayload =>
  ({ supported: true, paused: false, items, ...extra });

const multiplex = {
  subscribe: () => {}, unsubscribe: () => {}, connected: true, transport: 'lan', remoteDisabled: false,
} as unknown as MultiplexContextValue;

async function renderSettings(initial: ClipboardHistoryPayload | null) {
  fetchService.mockResolvedValue(initial);
  render(
    <MultiplexContext.Provider value={multiplex as unknown as MultiplexContextValue}>
      {(<ClipboardSettings />) as ReactNode}
    </MultiplexContext.Provider>,
  );
  await act(async () => {});
}

describe('ClipboardSettings', () => {
  beforeEach(() => {
    fetchService.mockReset();
    putService.mockReset();
    deleteService.mockReset();
  });

  it('pauses and resumes through the switch', async () => {
    putService.mockResolvedValueOnce(payload([item], { paused: true }));
    await renderSettings(payload([item]));
    const toggle = screen.getByRole('switch');
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(toggle);
    await waitFor(() => expect(putService).toHaveBeenCalledWith('/clipboard/history/paused', { paused: true }));
    await waitFor(() => expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false'));
  });

  it('clears the whole history', async () => {
    deleteService.mockResolvedValue(payload([]));
    await renderSettings(payload([item]));
    fireEvent.click(screen.getByRole('button', { name: 'panel.widget.clipboard.clear' }));
    await waitFor(() => expect(deleteService).toHaveBeenCalledWith('/clipboard/history'));
    await waitFor(() => expect((screen.getByRole('button', { name: 'panel.widget.clipboard.clear' }) as HTMLButtonElement).disabled).toBe(true));
  });

  it('reports a failed action inline', async () => {
    putService.mockResolvedValueOnce(null);
    await renderSettings(payload([item]));
    fireEvent.click(screen.getByRole('switch'));
    await waitFor(() => expect(screen.getByText('panel.widget.clipboard.actionFailed')).toBeTruthy());
  });
});
