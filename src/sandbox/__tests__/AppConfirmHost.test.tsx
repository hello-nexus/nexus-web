import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fetchService = vi.fn();
vi.mock('../../api/service', () => ({ fetchService: (...a: unknown[]) => fetchService(...a) }));
vi.mock('../../lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) => (params ? `${key} ${JSON.stringify(params)}` : key),
  }),
}));

import { AppConfirmHost } from '../AppConfirmHost';
import { _resetAppConfirmForTests, askUser } from '../appConfirm';

describe('AppConfirmHost', () => {
  beforeEach(() => { vi.useFakeTimers(); fetchService.mockReset(); fetchService.mockResolvedValue(null); });
  afterEach(() => { _resetAppConfirmForTests(); vi.useRealTimers(); });

  it('renders nothing while no app is asking', () => {
    render(<AppConfirmHost />);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('names the app and the exact power action, with Cancel first and Allow after it', () => {
    render(<AppConfirmHost />);

    act(() => { void askUser({ appId: 'a.b', appName: 'Pretty App', action: 'system.power', args: { action: 'shutdown' } }); });

    const dialog = screen.getByRole('alertdialog');
    expect(dialog.textContent).toContain('sdk.confirm.title {"app":"Pretty App"}');
    expect(dialog.textContent).toContain('sdk.confirm.intro {"app":"Pretty App"}');
    expect(dialog.textContent).toContain('sdk.confirm.power.shutdown');
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['confirm.cancel', 'sdk.confirm.allow']);
  });

  it.each([
    ['system.launch', { target: 'C:\\Games\\game.exe' }, 'sdk.confirm.launch {"target":"C:\\\\Games\\\\game.exe"}'],
    ['system.sendKeys', { keys: 'Ctrl+Shift+K' }, 'sdk.confirm.sendKeys {"keys":"Ctrl+Shift+K"}'],
    ['system.sendText', { text: 'hello' }, 'sdk.confirm.sendText {"text":"hello"}'],
  ])('shows what %s will do', (action, args, expected) => {
    render(<AppConfirmHost />);

    act(() => { void askUser({ appId: 'a.b', appName: 'App', action, args }); });

    expect(screen.getByRole('alertdialog').textContent).toContain(expected);
  });

  it('shows only the start of a long text', () => {
    render(<AppConfirmHost />);

    act(() => { void askUser({ appId: 'a.b', appName: 'App', action: 'system.sendText', args: { text: 'x'.repeat(500) } }); });

    const shown = screen.getByRole('alertdialog').textContent ?? '';
    expect(shown).toContain(`${'x'.repeat(200)}...`);
    expect(shown).not.toContain('x'.repeat(201));
  });

  it('names a launched shortcut by the name the user knows it by', async () => {
    fetchService.mockResolvedValue({ shortcuts: [{ id: 'app-1', name: 'Photo Editor' }] });
    render(<AppConfirmHost />);

    await act(async () => { void askUser({ appId: 'a.b', appName: 'App', action: 'system.launchShortcut', args: { id: 'app-1' } }); });

    expect(screen.getByRole('alertdialog').textContent).toContain('sdk.confirm.launchShortcut {"name":"Photo Editor"}');
  });

  it('resolves the waiting call with the answer: Cancel is a no, Allow a yes', async () => {
    render(<AppConfirmHost />);
    let first!: Promise<string>;
    act(() => { first = askUser({ appId: 'a.b', appName: 'App', action: 'system.power', args: { action: 'lock' } }); });
    fireEvent.click(screen.getByText('confirm.cancel'));
    expect(await first).toBe('no');

    let second!: Promise<string>;
    act(() => { second = askUser({ appId: 'c.d', appName: 'App', action: 'system.power', args: { action: 'lock' } }); });
    // A key pressed as the dialog opened cannot answer it: Allow stays disabled for a moment.
    expect((screen.getByRole('button', { name: 'sdk.confirm.allow' }) as HTMLButtonElement).disabled).toBe(true);
    act(() => { vi.advanceTimersByTime(600); });
    fireEvent.click(screen.getByRole('button', { name: 'sdk.confirm.allow' }));
    expect(await second).toBe('yes');
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
});
