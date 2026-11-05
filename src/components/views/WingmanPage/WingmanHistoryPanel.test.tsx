import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WingmanHistoryPanel } from './WingmanHistoryPanel';
import { runWingmanAction, type WingmanExchange } from '../../../api/wingman';

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) => {
      let text = key;
      if (params) for (const [k, v] of Object.entries(params)) text += ` ${k}=${v}`;
      return text;
    },
  }),
}));
vi.mock('../../../api/wingman', () => ({ runWingmanAction: vi.fn() }));
const toast = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('../../common/Toast/Toast', () => ({ useToastSafe: () => toast }));

const exchange = {
  id: 'e1', ts: '2026-11-04T10:00:00Z', question: 'q', answer: 'a', provider: 'p', model: 'm', effort: 'medium',
  actions: [
    { tool: 'get_lighting_state', args: {}, ok: true, summary: 's', ts: '2026-11-04T10:00:01Z' },
    { tool: 'set_brightness', args: { percent: 40 }, ok: true, summary: 's', ts: '2026-11-04T10:00:02Z' },
  ],
  usage: null, error: null, durationMs: 1,
} as WingmanExchange;

beforeEach(() => { vi.clearAllMocks(); });

describe('WingmanHistoryPanel', () => {
  it('runs the clicked action by its index in the exchange and toasts the summary', async () => {
    vi.mocked(runWingmanAction).mockResolvedValue({ kind: 'ok', summary: 'Brightness set to 40%' });
    const onSelect = vi.fn();
    render(<WingmanHistoryPanel exchanges={[exchange]} onNearEnd={vi.fn()} onSelect={onSelect} />);

    fireEvent.click(screen.getByRole('button', { name: /wingman\.history\.runAria/ }));
    await waitFor(() => expect(runWingmanAction).toHaveBeenCalledWith('e1', 1));
    await waitFor(() => expect(toast.push).toHaveBeenCalledWith({ title: 'wingman.history.runDone action=wingman.history.brightness percent=40' }));
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('never shows a JSON summary from the service in a toast', async () => {
    vi.mocked(runWingmanAction).mockResolvedValue({ kind: 'failed', summary: '{"error":"boom","trace":"at x"}' });
    render(<WingmanHistoryPanel exchanges={[exchange]} onNearEnd={vi.fn()} onSelect={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /wingman\.history\.runAria/ }));
    await waitFor(() => expect(toast.push).toHaveBeenCalled());
    expect(JSON.stringify(toast.push.mock.calls)).not.toContain('boom');
    expect(screen.queryByText(/boom/)).not.toBeInTheDocument();
  });

  it('toasts a network failure with its own message, not a raw key', async () => {
    vi.mocked(runWingmanAction).mockResolvedValue({ kind: 'error' });
    render(<WingmanHistoryPanel exchanges={[exchange]} onNearEnd={vi.fn()} onSelect={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /wingman\.history\.runAria/ }));
    await waitFor(() => expect(toast.push).toHaveBeenCalledWith({ title: 'wingman.history.runFailedAction action=wingman.history.brightness percent=40', body: 'wingman.history.run.error' }));
  });

  it('toasts a failure and keeps the jump control separate', async () => {
    vi.mocked(runWingmanAction).mockResolvedValue({ kind: 'disabled' });
    const onSelect = vi.fn();
    render(<WingmanHistoryPanel exchanges={[exchange]} onNearEnd={vi.fn()} onSelect={onSelect} />);

    fireEvent.click(screen.getByRole('button', { name: /wingman\.history\.runAria/ }));
    await waitFor(() => expect(toast.push).toHaveBeenCalledWith({ title: 'wingman.history.runFailedAction action=wingman.history.brightness percent=40', body: 'wingman.history.run.disabled' }));
    fireEvent.click(screen.getByRole('button', { name: 'wingman.history.jump' }));
    expect(onSelect).toHaveBeenCalledWith('e1');
  });
});
