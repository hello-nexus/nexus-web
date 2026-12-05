import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const topic = vi.hoisted(() => ({ cb: null as null | ((raw: unknown) => void) }));
vi.mock('../../../hooks/useMultiplexSocket', () => ({
  useTopicCallback: (_t: string, enabled: boolean, cb: (raw: unknown) => void) => { topic.cb = enabled ? cb : null; },
}));
vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) => (params ? `${key} ${JSON.stringify(params)}` : key),
  }),
}));
vi.mock('../../../api/wingman', () => ({
  WINGMAN_CONFIRM_TOPIC: 'wingman/confirm',
  fetchWingmanConfirm: vi.fn(),
  answerWingmanConfirm: vi.fn(),
}));

import { answerWingmanConfirm, fetchWingmanConfirm, type WingmanConfirm } from '../../../api/wingman';
import { WingmanConfirmHost, formatCpu, formatMemory } from './WingmanConfirmHost';

const chrome: WingmanConfirm = { id: 'c1', tool: 'end_process', name: 'chrome', displayName: 'Chrome Browser', instances: 3, memoryMb: 2048, cpuPercent: 12.34 };

const flush = () => act(async () => { await Promise.resolve(); });

describe('WingmanConfirmHost', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    topic.cb = null;
    vi.mocked(fetchWingmanConfirm).mockReset().mockResolvedValue(null);
    vi.mocked(answerWingmanConfirm).mockReset().mockResolvedValue(true);
  });
  afterEach(() => { vi.useRealTimers(); });

  it('renders nothing while no prompt is open', async () => {
    render(<WingmanConfirmHost enabled />);
    await flush();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('shows the app, its process and its memory and CPU, with Cancel first', async () => {
    vi.mocked(fetchWingmanConfirm).mockResolvedValue(chrome);
    render(<WingmanConfirmHost enabled />);
    await flush();

    const dialog = screen.getByRole('alertdialog');
    expect(dialog.textContent).toContain('"app":"Chrome Browser"');
    expect(dialog.textContent).toContain('wingman.confirm.messageNamed');
    expect(dialog.textContent).toContain('"process":"chrome"');
    expect(dialog.textContent).toContain(`"memory":"${formatMemory(2048)}"`);
    expect(dialog.textContent).toContain(`"cpu":"${formatCpu(12.34)}"`);
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['confirm.cancel', 'wingman.confirm.end']);
  });

  it('Cancel declines and closes the prompt', async () => {
    vi.mocked(fetchWingmanConfirm).mockResolvedValue(chrome);
    render(<WingmanConfirmHost enabled />);
    await flush();

    fireEvent.click(screen.getByRole('button', { name: 'confirm.cancel' }));

    expect(answerWingmanConfirm).toHaveBeenCalledExactlyOnceWith('c1', false);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('End approves only once the arm delay has passed', async () => {
    vi.mocked(fetchWingmanConfirm).mockResolvedValue(chrome);
    render(<WingmanConfirmHost enabled />);
    await flush();
    const end = screen.getByRole('button', { name: 'wingman.confirm.end' });

    expect(end).toBeDisabled();
    act(() => { vi.advanceTimersByTime(600); });
    expect(end).toBeEnabled();
    fireEvent.click(end);

    expect(answerWingmanConfirm).toHaveBeenCalledExactlyOnceWith('c1', true);
  });

  it('opens when the service announces a prompt on the topic, and closes when it is gone', async () => {
    render(<WingmanConfirmHost enabled />);
    await flush();
    expect(screen.queryByRole('alertdialog')).toBeNull();

    vi.mocked(fetchWingmanConfirm).mockResolvedValue(chrome);
    act(() => { topic.cb?.({ revision: 1 }); });
    await flush();
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();

    vi.mocked(fetchWingmanConfirm).mockResolvedValue(null);
    act(() => { topic.cb?.({ revision: 2 }); });
    await flush();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(answerWingmanConfirm).not.toHaveBeenCalled();
  });

  it('keeps an open prompt when a read fails, and does not bring back one already answered', async () => {
    vi.mocked(fetchWingmanConfirm).mockResolvedValue(chrome);
    render(<WingmanConfirmHost enabled />);
    await flush();

    vi.mocked(fetchWingmanConfirm).mockResolvedValue(undefined);
    act(() => { topic.cb?.({ revision: 1 }); });
    await flush();
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();

    // A read that was already in flight when the user answered still returns the same prompt.
    vi.mocked(fetchWingmanConfirm).mockResolvedValue(chrome);
    fireEvent.click(screen.getByRole('button', { name: 'confirm.cancel' }));
    await flush();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(answerWingmanConfirm).toHaveBeenCalledTimes(1);
  });

  it('looks again when the window comes back, in case a frame was lost', async () => {
    render(<WingmanConfirmHost enabled />);
    await flush();
    expect(fetchWingmanConfirm).toHaveBeenCalledTimes(1);

    vi.mocked(fetchWingmanConfirm).mockResolvedValue(chrome);
    act(() => { window.dispatchEvent(new Event('focus')); });
    await flush();

    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  });

  it('does nothing while disabled', async () => {
    render(<WingmanConfirmHost enabled={false} />);
    await flush();
    expect(fetchWingmanConfirm).not.toHaveBeenCalled();
  });
});
