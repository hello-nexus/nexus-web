import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CobrowseTransport } from '../shared/cobrowseTransport';
import type { ViewerControllerHooks } from './viewerController';

const state = vi.hoisted(() => ({
  hooks: null as unknown as ViewerControllerHooks,
  blocked: false,
  sendInput: vi.fn(),
  send: vi.fn(),
}));

vi.mock('../../lib/i18n', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));

vi.mock('./viewerController', () => ({
  ViewerController: class {
    host = {
      setScale: vi.fn(),
      hoverAt: vi.fn(),
      isBlockedAt: () => state.blocked,
      frameElement: null,
    };
    send = state.send;
    sendInput = state.sendInput;
    constructor(_t: unknown, _root: unknown, hooks: ViewerControllerHooks) { state.hooks = hooks; }
    dispose() {}
  },
}));

import { CobrowseViewer } from './CobrowseViewer';

const transport = { brandName: 'Brand', clock: () => null } as unknown as CobrowseTransport;

describe('CobrowseViewer input', () => {
  beforeEach(() => {
    state.blocked = false;
    state.sendInput.mockClear();
    state.send.mockClear();
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} });
    Element.prototype.setPointerCapture = () => {};
    Element.prototype.releasePointerCapture = () => {};
    Element.prototype.hasPointerCapture = () => false;
  });

  const withViewport = () => {
    act(() => { state.hooks.onViewport({ w: 1000, h: 800 }); });
    const overlay = screen.getByTestId('cobrowse-overlay');
    overlay.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 800, right: 1000, bottom: 800, x: 0, y: 0, toJSON() {} });
    return overlay;
  };

  it('lets Ctrl+V and Cmd+V through so the paste event runs, and sends the pasted text', () => {
    render(<CobrowseViewer transport={transport} onEnd={vi.fn()} />);
    const overlay = withViewport();
    for (const mods of [{ ctrlKey: true }, { metaKey: true }]) {
      const down = new KeyboardEvent('keydown', { key: 'v', bubbles: true, cancelable: true, ...mods });
      overlay.dispatchEvent(down);
      expect(down.defaultPrevented).toBe(false);
    }
    expect(state.sendInput).not.toHaveBeenCalled();
    fireEvent.paste(overlay, { clipboardData: { getData: () => 'hello' } });
    expect(state.sendInput).toHaveBeenCalledWith({ kind: 'text', text: 'hello' });
    const plain = new KeyboardEvent('keydown', { key: 'v', bubbles: true, cancelable: true });
    overlay.dispatchEvent(plain);
    expect(plain.defaultPrevented).toBe(true);
  });

  it('sends the click when the press is released on an allowed control and drops it over a blocked one', () => {
    render(<CobrowseViewer transport={transport} onEnd={vi.fn()} />);
    const overlay = withViewport();
    fireEvent.pointerDown(overlay, { clientX: 10, clientY: 10, button: 0, pointerId: 1 });
    fireEvent.pointerUp(overlay, { clientX: 10, clientY: 10, button: 0, pointerId: 1 });
    expect(state.sendInput.mock.calls.map(([i]) => i.kind)).toEqual(['down', 'up', 'click']);

    state.sendInput.mockClear();
    fireEvent.pointerDown(overlay, { clientX: 10, clientY: 10, button: 0, pointerId: 1 });
    state.blocked = true;
    fireEvent.pointerUp(overlay, { clientX: 500, clientY: 10, button: 0, pointerId: 1 });
    expect(state.sendInput.mock.calls.map(([i]) => i.kind)).toEqual(['down', 'up']);
  });

  it('tells the rep that a file was refused until the next press', () => {
    render(<CobrowseViewer transport={transport} onEnd={vi.fn()} />);
    const overlay = withViewport();
    expect(screen.queryByRole('alert')).toBeNull();
    act(() => { state.hooks.onFileRefused(); });
    expect(screen.getByRole('alert')).toHaveTextContent('assist.viewer.fileRefused');
    fireEvent.pointerDown(overlay, { clientX: 10, clientY: 10, button: 0, pointerId: 1 });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows the reconnecting state while the live leg is down', () => {
    render(<CobrowseViewer transport={transport} onEnd={vi.fn()} />);
    expect(screen.queryByTestId('cobrowse-reconnecting')).toBeNull();
    act(() => { state.hooks.onReconnecting(true); });
    expect(screen.getByTestId('cobrowse-reconnecting')).toHaveTextContent('assist.console.session.reconnecting');
  });
});
