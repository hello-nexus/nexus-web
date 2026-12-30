import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const setPcClipboardText = vi.fn<(text: string) => Promise<boolean>>();
let localhostUnreachable = false;
vi.mock('../api/clipboardHistory', () => ({ setPcClipboardText: (text: string) => setPcClipboardText(text) }));
vi.mock('../api/service', () => ({ isLocalhostUnreachable: () => localhostUnreachable }));

import { copyWidgetText } from './clipboard';

describe('copyWidgetText', () => {
  const writeText = vi.fn<(text: string) => Promise<void>>();
  const execCommand = vi.fn(() => false);

  beforeEach(() => {
    setPcClipboardText.mockReset().mockResolvedValue(true);
    writeText.mockReset().mockResolvedValue(undefined);
    execCommand.mockClear();
    localhostUnreachable = false;
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    Object.defineProperty(document, 'execCommand', { value: execCommand, configurable: true });
  });

  afterEach(() => {
    Reflect.deleteProperty(navigator, 'clipboard');
    vi.restoreAllMocks();
  });

  it('copies a streamed screen only to the PC clipboard, never the renderer\'s own, even with focus', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    setPcClipboardText.mockResolvedValue(false);
    expect(await copyWidgetText('42', 'pc')).toBe(false);
    expect(setPcClipboardText).toHaveBeenCalledWith('42');
    expect(writeText).not.toHaveBeenCalled();
    expect(execCommand).not.toHaveBeenCalled();
  });

  it('copies a kiosk screen to the PC clipboard through the service first', async () => {
    expect(await copyWidgetText('42', 'pcFirst')).toBe(true);
    expect(setPcClipboardText).toHaveBeenCalledWith('42');
    expect(writeText).not.toHaveBeenCalled();
    expect(execCommand).not.toHaveBeenCalled();
  });

  it('reports a refused PC copy on an unfocused screen this PC renders', async () => {
    setPcClipboardText.mockResolvedValue(false);
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    expect(await copyWidgetText('42', 'pcFirst')).toBe(false);
    expect(writeText).not.toHaveBeenCalled();
  });

  it('falls back to the browser when the service refuses a focused page, such as an LCD layout opened on another device', async () => {
    setPcClipboardText.mockResolvedValue(false);
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    expect(await copyWidgetText('42', 'pcFirst')).toBe(true);
    expect(writeText).toHaveBeenCalledWith('42');
  });

  it('copies through the browser on the dashboard and phones', async () => {
    expect(await copyWidgetText('42', 'browser')).toBe(true);
    expect(writeText).toHaveBeenCalledWith('42');
    expect(setPcClipboardText).not.toHaveBeenCalled();
  });

  it('falls back to the PC clipboard when the browser refuses on this PC', async () => {
    writeText.mockRejectedValue(new Error('Document is not focused'));
    expect(await copyWidgetText('42', 'browser')).toBe(true);
    expect(execCommand).toHaveBeenCalledWith('copy');
    expect(setPcClipboardText).toHaveBeenCalledWith('42');
  });

  it('never tries the PC clipboard from a page that cannot reach this PC', async () => {
    writeText.mockRejectedValue(new Error('denied'));
    localhostUnreachable = true;
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    expect(await copyWidgetText('42', 'browser')).toBe(false);
    expect(await copyWidgetText('42', 'pc')).toBe(false);
    expect(setPcClipboardText).not.toHaveBeenCalled();
  });
});
