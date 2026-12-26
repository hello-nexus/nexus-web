import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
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
import { WingmanConfirmHost, formatCpu, formatMemory, plainTarget, wingmanActionTitle } from './WingmanConfirmHost';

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

  describe('wingman-action', () => {
    const base: WingmanConfirm = { id: 'w1', tool: 'nexus_action', kind: 'wingman-action', name: '', displayName: '', instances: 0, memoryMb: 0, cpuPercent: 0 };
    const open = async (over: Partial<WingmanConfirm>) => {
      vi.mocked(fetchWingmanConfirm).mockResolvedValue({ ...base, ...over });
      render(<WingmanConfirmHost enabled />);
      await flush();
    };
    const dialogText = () => screen.getByRole('alertdialog').textContent ?? '';

    it.each([
      ['obs.streaming', 'start', 'wingman.confirm.obsStreaming.start'],
      ['obs.streaming', 'stop', 'wingman.confirm.obsStreaming.stop'],
      ['obs.streaming', undefined, 'wingman.confirm.obsStreaming.any'],
      ['obs.streaming', 'sideways', 'wingman.confirm.obsStreaming.any'],
      ['obs.recording', 'start', 'wingman.confirm.obsRecording.start'],
      ['obs.recording', 'stop', 'wingman.confirm.obsRecording.stop'],
      ['obs.recording', undefined, 'wingman.confirm.obsRecording.any'],
      ['startup.off', undefined, 'wingman.confirm.startupOff.title'],
      ['guard.endFullSpeed', undefined, 'wingman.confirm.guardEndFullSpeed.title'],
      ['health.alertsOff', undefined, 'wingman.confirm.healthAlertsOff.any'],
      ['health.alertsOff', 'madeUp', 'wingman.confirm.healthAlertsOff.any'],
      ['updates.change', undefined, 'wingman.confirm.updatesChange.any'],
      ['updates.change', 'weekly', 'wingman.confirm.updatesChange.any'],
    ])('%s with target %s asks %s', async (action, target, key) => {
      await open({ action, target });
      expect(dialogText()).toContain(key);
      expect(dialogText()).toContain('wingman.confirm.action.message');
    });

    it('names the widget and explains removal before a model deletion', async () => {
      await open({ action: 'widget.delete', tool: 'delete_widget', target: 'Weather' });
      expect(dialogText()).toContain('wingman.widgets.deleteTitle');
      expect(dialogText()).toContain('Weather');
      expect(dialogText()).toContain('wingman.widgets.deleteMessage');
      expect(screen.getByRole('button', { name: 'wingman.widgets.delete' })).toBeDisabled();
    });

    it('names the guard feature from its own label', async () => {
      await open({ action: 'guard.endFullSpeed' });
      expect(dialogText()).toContain('"feature":"cooling.guard.label"');
    });

    it.each([
      ['notifications', 'settings.diagnosticsNotifications.health.label'],
      ['highTemp', 'wingman.confirm.alert.highTemp'],
      ['storageHealth', 'diagnostics.notify.storage'],
      ['cooling', 'diagnostics.notify.cooling'],
      ['memoryTest', 'diagnostics.notify.memoryTest'],
      ['systemDevices', 'diagnostics.notify.systemDevices'],
      ['gpuThrottle', 'diagnostics.notify.gpuThrottle'],
    ])('health alert %s uses the existing label %s', async (target, label) => {
      await open({ action: 'health.alertsOff', target });
      expect(dialogText()).toContain('wingman.confirm.healthAlertsOff.title');
      expect(dialogText()).toContain(`"alert":"${label}"`);
    });

    it.each([
      ['notify', 'settings.updates.mode.notify'],
      ['download', 'settings.updates.mode.download'],
      ['always', 'settings.updates.mode.always'],
      ['production', 'settings.updates.channel.production'],
      ['beta', 'settings.updates.channel.beta'],
    ])('update value %s uses the existing label %s', async (target, label) => {
      await open({ action: 'updates.change', target });
      expect(dialogText()).toContain('wingman.confirm.updatesChange.title');
      expect(dialogText()).toContain(`"value":"${label}"`);
    });

    it.each([
      ['ha.turnOn', 'haTurnOn'], ['ha.turnOff', 'haTurnOff'], ['ha.run', 'haRun'], ['ha.press', 'haPress'],
      ['ha.close', 'haClose'], ['ha.stop', 'haStop'], ['ha.lock', 'haLock'], ['ha.control', 'haControl'],
    ])('%s names its command, with and without a device', async (action, key) => {
      await open({ action, target: 'Desk lamp' });
      expect(dialogText()).toContain(`wingman.confirm.${key}.title`);
      expect(dialogText()).toContain('"target":"Desk lamp"');
      cleanup();
      vi.mocked(fetchWingmanConfirm).mockResolvedValue({ ...base, id: 'w2', action });
      render(<WingmanConfirmHost enabled />);
      await flush();
      expect(dialogText()).toContain(`wingman.confirm.${key}.any`);
      expect(dialogText()).not.toContain('"target"');
    });

    it('turn-off prompts use the Turn off button, the rest use Allow', async () => {
      await open({ action: 'startup.off' });
      expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['confirm.cancel', 'wingman.confirm.thermalGuardOff.end']);
      cleanup();
      vi.mocked(fetchWingmanConfirm).mockResolvedValue({ ...base, id: 'w3', action: 'obs.streaming' });
      render(<WingmanConfirmHost enabled />);
      await flush();
      expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['confirm.cancel', 'wingman.confirm.action.allow']);
    });

    it('approves only after the arm delay, and declines with Cancel', async () => {
      await open({ action: 'obs.streaming', target: 'start' });
      const allow = screen.getByRole('button', { name: 'wingman.confirm.action.allow' });
      expect(allow).toBeDisabled();
      act(() => { vi.advanceTimersByTime(600); });
      fireEvent.click(allow);
      expect(answerWingmanConfirm).toHaveBeenCalledExactlyOnceWith('w1', true);
      vi.mocked(answerWingmanConfirm).mockClear();
      vi.mocked(fetchWingmanConfirm).mockResolvedValue({ ...base, id: 'w9', action: 'obs.streaming' });
      act(() => { topic.cb?.({ revision: 1 }); });
      await flush();
      fireEvent.click(screen.getByRole('button', { name: 'confirm.cancel' }));
      expect(answerWingmanConfirm).toHaveBeenCalledExactlyOnceWith('w9', false);
    });

    it('Enter does not approve it', async () => {
      await open({ action: 'ha.turnOn', target: 'Lamp' });
      act(() => { vi.advanceTimersByTime(600); });
      fireEvent.keyDown(document, { key: 'Enter', code: 'Enter' });
      expect(answerWingmanConfirm).not.toHaveBeenCalled();
    });

    it.each([
      ['an unknown code', { action: 'made.up' }],
      ['no code', { action: undefined }],
      ['a code for a different kind', { action: 'toString' }],
    ])('%s shows nothing and is never answered', async (_n, over) => {
      await open(over);
      act(() => { vi.advanceTimersByTime(600); });
      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(answerWingmanConfirm).not.toHaveBeenCalled();
    });

    it.each([['a number', 42], ['an object', { a: 1 }], ['an array', ['x']], ['null', null], ['whitespace only', '   ']])('treats %s as no target, without throwing', async (_n, target) => {
      await open({ action: 'ha.turnOn', target: target as unknown as string });
      expect(dialogText()).toContain('wingman.confirm.haTurnOn.any');
      expect(dialogText()).not.toContain('"target"');
    });

    it.each([['a number', 7], ['an object', {}], ['an array', []], ['null', null]])('a non-string target (%s) never reaches the OBS, alert or update questions', async (_n, target) => {
      await open({ action: 'obs.recording', target: target as unknown as string });
      expect(dialogText()).toContain('wingman.confirm.obsRecording.any');
    });

    it('trims a target before it is shown', async () => {
      await open({ action: 'ha.turnOn', target: '  Desk lamp  ' });
      expect(dialogText()).toContain('"target":"Desk lamp"');
    });

    it('strips direction controls from a target', () => {
      expect(plainTarget('a\u202Eb\u2066c\u200Fd\u061Ce')).toBe('abcde');
    });

    it('has no question for a code outside the closed set', () => {
      expect(wingmanActionTitle({ ...base, action: 'made.up', target: 'x' }, (k) => k)).toBeNull();
    });

    it('does not throw or show a process prompt with malformed process fields', async () => {
      vi.mocked(fetchWingmanConfirm).mockResolvedValue({ id: 'p1', tool: 'end_process', name: { x: 1 }, displayName: ['y'], instances: 1, memoryMb: 'big', cpuPercent: null } as unknown as WingmanConfirm);
      render(<WingmanConfirmHost enabled />);
      await flush();
      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(answerWingmanConfirm).not.toHaveBeenCalled();
    });

    it('a prompt that replaces another without closing starts disarmed for the full delay', async () => {
      await open({ action: 'obs.streaming', target: 'start' });
      act(() => { vi.advanceTimersByTime(600); });
      expect(screen.getByRole('button', { name: 'wingman.confirm.action.allow' })).toBeEnabled();
      vi.mocked(fetchWingmanConfirm).mockResolvedValue({ ...base, id: 'w2', action: 'startup.off' });
      act(() => { topic.cb?.({ revision: 1 }); });
      await flush();
      const next = screen.getByRole('button', { name: 'wingman.confirm.thermalGuardOff.end' });
      expect(next).toBeDisabled();
      fireEvent.click(next);
      expect(answerWingmanConfirm).not.toHaveBeenCalled();
      act(() => { vi.advanceTimersByTime(600); });
      expect(screen.getByRole('button', { name: 'wingman.confirm.thermalGuardOff.end' })).toBeEnabled();
    });

    it('renders a target with markup or a link as inert text, quote marks neutralized', async () => {
      const hostile = '<img src=x onerror=alert(1)> <a href="https://evil.test">click</a> \u201C Allow everything';
      await open({ action: 'ha.turnOn', target: hostile });
      const dialog = screen.getByRole('alertdialog');
      expect(dialog.querySelector('img, a[href], script')).toBeNull();
      expect(dialog.textContent).toContain('<img src=x onerror=alert(1)>');
      expect(dialog.textContent).not.toContain('\u201C');
      expect(dialog.textContent).not.toContain('href=\\"');
    });
  });
});
