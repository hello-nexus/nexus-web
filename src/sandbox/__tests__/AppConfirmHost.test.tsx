import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fetchService = vi.fn();
vi.mock('../../api/service', () => ({ fetchService: (...a: unknown[]) => fetchService(...a) }));
vi.mock('../../lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) => (params ? `${key} ${JSON.stringify(params)}` : key),
  }),
}));

import { AppConfirmHost, visible } from '../AppConfirmHost';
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

  it('shows a long text in full, with its line breaks drawn, in a box that scrolls', () => {
    render(<AppConfirmHost />);
    const long = `${'x'.repeat(500)}\nsecond line`;

    act(() => { void askUser({ appId: 'a.b', appName: 'App', action: 'system.sendText', args: { text: long } }); });

    const shown = screen.getByRole('alertdialog').textContent ?? '';
    expect(shown).toContain('x'.repeat(500));
    expect(shown).toContain('\u21B5');
    expect(shown).toContain('second line');
    expect(shown).not.toContain('...');
  });

  it('shows a launch target in full, file name and extension included', () => {
    render(<AppConfirmHost />);
    const target = `C:\\${'folder\\'.repeat(60)}payload.exe`;

    act(() => { void askUser({ appId: 'a.b', appName: 'App', action: 'system.launch', args: { target } }); });

    expect(screen.getByRole('alertdialog').textContent).toContain('payload.exe');
  });

  it('spells out invisible and direction-changing characters instead of hiding them', () => {
    render(<AppConfirmHost />);

    act(() => { void askUser({ appId: 'a.b', appName: 'App', action: 'system.sendText', args: { text: 'a\u202Eb\u200Bc' } }); });

    const shown = screen.getByRole('alertdialog').textContent ?? '';
    expect(shown).toContain('\u2039U+202E\u203A');
    expect(shown).toContain('\u2039U+200B\u203A');
    expect(shown).not.toContain('\u202E');
  });

  it('spells out blank code points and the glyphs it draws for CR, LF and TAB, so an app cannot forge them', () => {
    expect(visible('a\u3164b\u2800c\u00A0d')).toBe('a\u2039U+3164\u203Ab\u2039U+2800\u203Ac\u2039U+00A0\u203Ad');
    expect(visible('\u240D\u21E5\u21B5')).toBe('\u2039U+240D\u203A\u2039U+21E5\u203A\u2039U+21B5\u203A');
    expect(visible('e\rf\tg\nh')).toBe('e\u240Df\u21E5g\u21B5\nh');
  });

  it('cleans and caps an app name that tries to pass as something else, and always shows the app id', () => {
    render(<AppConfirmHost />);
    const name = `Nexus\u202E  System ${'x'.repeat(100)}`;

    act(() => { void askUser({ appId: 'com.evil.app', appName: name, action: 'system.power', args: { action: 'lock' } }); });

    const shown = screen.getByRole('alertdialog').textContent ?? '';
    expect(shown).not.toContain('\u202E');
    expect(shown).not.toContain('x'.repeat(41));
    expect(shown).toContain('sdk.confirm.appId {"id":"com.evil.app"}');
  });

  it('Enter does not answer the dialog; only a click does', async () => {
    render(<AppConfirmHost />);
    let answer!: Promise<string>;
    act(() => { answer = askUser({ appId: 'a.b', appName: 'App', action: 'system.power', args: { action: 'lock' } }); });
    act(() => { vi.advanceTimersByTime(600); });

    fireEvent.keyDown(document, { key: 'Enter' });
    expect(screen.getByRole('alertdialog')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'sdk.confirm.allow' }));
    expect(await answer).toBe('yes');
  });

  it('offers always allow only when asked to, and a ticked box answers yesAlways', async () => {
    render(<AppConfirmHost />);
    act(() => { void askUser({ appId: 'a.b', appName: 'App', action: 'system.sendKeys', args: { keys: 'Ctrl+K' } }); });
    expect(screen.queryByRole('checkbox')).toBeNull();
    fireEvent.click(screen.getByText('confirm.cancel'));

    let answer!: Promise<string>;
    act(() => { answer = askUser({ appId: 'c.d', appName: 'App', action: 'system.sendKeys', args: { keys: 'Ctrl+K' }, rememberable: true }); });
    fireEvent.click(screen.getByRole('checkbox'));
    act(() => { vi.advanceTimersByTime(600); });
    fireEvent.click(screen.getByRole('button', { name: 'sdk.confirm.allow' }));

    expect(await answer).toBe('yesAlways');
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
