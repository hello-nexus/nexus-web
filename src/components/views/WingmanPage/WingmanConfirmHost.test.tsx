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
const prefs = vi.hoisted(() => ({ unit: 'c' as 'c' | 'f' }));
vi.mock('../../../hooks/useUiSettings', () => ({
  useUnitPrefs: () => ({ monitoringTempUnit: prefs.unit, numberFormat: 'system' }),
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
    prefs.unit = 'c';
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

  describe('kinds', () => {
    const guardOff: WingmanConfirm = { id: 'g1', tool: 'set_thermal_guard', kind: 'thermal-guard-off', name: '', displayName: '', instances: 0, memoryMb: 0, cpuPercent: 0 };

    it('thermal-guard-off shows its own title and message, with no process details', async () => {
      vi.mocked(fetchWingmanConfirm).mockResolvedValue(guardOff);
      render(<WingmanConfirmHost enabled />);
      await flush();

      const dialog = screen.getByRole('alertdialog');
      expect(dialog.textContent).toContain('wingman.confirm.thermalGuardOff.title');
      expect(dialog.textContent).toContain('wingman.confirm.thermalGuardOff.message');
      expect(dialog.textContent).toContain('"feature":"cooling.guard.label"');
      expect(dialog.textContent).toContain('"page":"settings.title"');
      expect(dialog.textContent).not.toContain('wingman.confirm.title');
      expect(dialog.textContent).not.toContain('wingman.confirm.note');
      expect(dialog.textContent).not.toContain('memory');
      expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['confirm.cancel', 'wingman.confirm.thermalGuardOff.end']);
    });

    it('thermal-guard-off approves after the arm delay and declines with Cancel', async () => {
      vi.mocked(fetchWingmanConfirm).mockResolvedValue(guardOff);
      render(<WingmanConfirmHost enabled />);
      await flush();
      const turnOff = screen.getByRole('button', { name: 'wingman.confirm.thermalGuardOff.end' });
      expect(turnOff).toBeDisabled();
      act(() => { vi.advanceTimersByTime(600); });
      fireEvent.click(turnOff);
      expect(answerWingmanConfirm).toHaveBeenCalledExactlyOnceWith('g1', true);

      vi.mocked(answerWingmanConfirm).mockClear();
      vi.mocked(fetchWingmanConfirm).mockResolvedValue({ ...guardOff, id: 'g2' });
      act(() => { topic.cb?.({ revision: 1 }); });
      await flush();
      fireEvent.click(screen.getByRole('button', { name: 'confirm.cancel' }));
      expect(answerWingmanConfirm).toHaveBeenCalledExactlyOnceWith('g2', false);
    });

    it.each([[undefined], ['end-process']])('kind %s renders the process prompt', async (kind) => {
      vi.mocked(fetchWingmanConfirm).mockResolvedValue({ ...chrome, kind });
      render(<WingmanConfirmHost enabled />);
      await flush();
      const dialog = screen.getByRole('alertdialog');
      expect(dialog.textContent).toContain('wingman.confirm.messageNamed');
      expect(dialog.textContent).toContain('wingman.confirm.note');
      expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['confirm.cancel', 'wingman.confirm.end']);
    });

    const limit: WingmanConfirm = { ...guardOff, id: 'l1', tool: 'set_thermal_guard', kind: 'thermal-guard-limit', fromC: 90, toC: 100 };

    it('thermal-guard-limit shows both temperatures and no process details', async () => {
      vi.mocked(fetchWingmanConfirm).mockResolvedValue(limit);
      render(<WingmanConfirmHost enabled />);
      await flush();

      const dialog = screen.getByRole('alertdialog');
      expect(dialog.textContent).toContain('wingman.confirm.thermalGuardLimit.title');
      expect(dialog.textContent).toContain('"to":"100°C"');
      expect(dialog.textContent).toContain('"from":"90°C"');
      expect(dialog.textContent).toContain('"page":"settings.title"');
      expect(dialog.textContent).not.toContain('wingman.confirm.title');
      expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['confirm.cancel', 'wingman.confirm.thermalGuardLimit.end']);
    });

    it('thermal-guard-limit follows the Fahrenheit setting', async () => {
      prefs.unit = 'f';
      vi.mocked(fetchWingmanConfirm).mockResolvedValue(limit);
      render(<WingmanConfirmHost enabled />);
      await flush();
      const dialog = screen.getByRole('alertdialog');
      expect(dialog.textContent).toContain('"to":"212°F"');
      expect(dialog.textContent).toContain('"from":"194°F"');
    });

    it('thermal-guard-limit approves only after the arm delay and declines with Cancel', async () => {
      vi.mocked(fetchWingmanConfirm).mockResolvedValue(limit);
      render(<WingmanConfirmHost enabled />);
      await flush();
      const raise = screen.getByRole('button', { name: 'wingman.confirm.thermalGuardLimit.end' });
      expect(raise).toBeDisabled();
      act(() => { vi.advanceTimersByTime(600); });
      fireEvent.click(raise);
      expect(answerWingmanConfirm).toHaveBeenCalledExactlyOnceWith('l1', true);

      vi.mocked(answerWingmanConfirm).mockClear();
      vi.mocked(fetchWingmanConfirm).mockResolvedValue({ ...limit, id: 'l2' });
      act(() => { topic.cb?.({ revision: 1 }); });
      await flush();
      fireEvent.click(screen.getByRole('button', { name: 'confirm.cancel' }));
      expect(answerWingmanConfirm).toHaveBeenCalledExactlyOnceWith('l2', false);
    });

    it.each([['thermal-guard-off', guardOff], ['thermal-guard-limit', limit]])('Enter does not approve the %s prompt', async (_name, prompt) => {
      vi.mocked(fetchWingmanConfirm).mockResolvedValue(prompt);
      render(<WingmanConfirmHost enabled />);
      await flush();
      act(() => { vi.advanceTimersByTime(600); });
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Enter', code: 'Enter' });
      fireEvent.keyDown(document, { key: 'Enter', code: 'Enter' });
      fireEvent.keyDown(window, { key: 'Enter', code: 'Enter' });
      expect(answerWingmanConfirm).not.toHaveBeenCalled();
      expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    });

    it.each([
      ['thermal-guard-limit without toC', { ...limit, toC: undefined }],
      ['thermal-guard-limit with a non-finite toC', { ...limit, toC: Number.NaN }],
      ['thermal-guard-limit without fromC', { ...limit, fromC: undefined }],
      ['an unknown kind', { ...guardOff, id: 'x1', kind: 'from-the-future' }],
      ['an empty kind', { ...guardOff, id: 'x2', kind: '' }],
    ])('%s shows no prompt and is never answered', async (_name, prompt) => {
      vi.mocked(fetchWingmanConfirm).mockResolvedValue(prompt);
      render(<WingmanConfirmHost enabled />);
      await flush();
      act(() => { vi.advanceTimersByTime(600); });
      act(() => { topic.cb?.({ revision: 1 }); });
      await flush();
      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(answerWingmanConfirm).not.toHaveBeenCalled();
    });
  });
});
