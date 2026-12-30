import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PanelWidget } from '../../types';
import { WebViewSettings } from './WebViewSettings';
import { PanelDigitizerProvider } from '../common/PanelDisplayBoundContext';

const widget = { id: 'w1', type: 'web-view', size: '4x4', config: { url: 'https://example.com/' } } as PanelWidget;
const base = { widget, onUpdate: vi.fn(), onResize: vi.fn() };

describe('WebViewSettings URL field', () => {
  it('is an editable input on a surface with a keyboard', () => {
    render(<WebViewSettings {...base} surface="phone" />);
    expect(screen.getByDisplayValue('https://example.com/')).toBeTruthy();
    expect(screen.queryByText('common.desktopOnly')).toBeNull();
  });

  it('is plain text with the desktop-only badge on a touch panel', () => {
    render(<WebViewSettings {...base} surface="y70" />);
    expect(screen.queryByDisplayValue('https://example.com/')).toBeNull();
    expect(screen.getByText('https://example.com/')).toBeTruthy();
    expect(screen.getByText('common.desktopOnly')).toBeTruthy();
  });

  it('stays editable on a touch panel edited from the desktop', () => {
    render(<WebViewSettings {...base} surface="y70" desktopEditor />);
    expect(screen.getByDisplayValue('https://example.com/')).toBeTruthy();
  });
});

describe('WebViewSettings URL field on a hosted display', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is an editable input on a plain monitor panel under a kiosk host', () => {
    vi.stubGlobal('chrome', { webview: { postMessage: () => {} } });
    render(<PanelDigitizerProvider value={false}><WebViewSettings {...base} surface="monitor" /></PanelDigitizerProvider>);
    expect(screen.getByDisplayValue('https://example.com/')).toBeTruthy();
    expect(screen.queryByText('common.desktopOnly')).toBeNull();
  });
});

describe('WebViewSettings touch the page', () => {
  it('is on for an instance with no stored value and saves off when switched', () => {
    const onUpdate = vi.fn();
    render(<WebViewSettings {...base} onUpdate={onUpdate} surface="phone" />);
    const toggle = screen.getByRole('switch', { name: /web-view\.settings\.interactive/ });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(toggle);
    expect(onUpdate).toHaveBeenCalledWith({ interactive: false });
  });

  it('reads off from the stored value', () => {
    const off = { ...widget, config: { url: 'https://example.com/', interactive: false } } as PanelWidget;
    render(<WebViewSettings {...base} widget={off} surface="phone" />);
    expect(screen.getByRole('switch', { name: /web-view\.settings\.interactive/ }).getAttribute('aria-checked')).toBe('false');
  });
});

describe('WebViewSettings allow microphone and camera', () => {
  it('is off for an instance with no stored value and saves on when switched', () => {
    const onUpdate = vi.fn();
    render(<WebViewSettings {...base} onUpdate={onUpdate} surface="phone" />);
    const toggle = screen.getByRole('switch', { name: /web-view\.settings\.media/ });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(toggle);
    expect(onUpdate).toHaveBeenCalledWith({ allowMedia: true });
  });

  it('reads on from the stored value and saves off when switched', () => {
    const onUpdate = vi.fn();
    const on = { ...widget, config: { url: 'https://example.com/', allowMedia: true } } as PanelWidget;
    render(<WebViewSettings {...base} widget={on} onUpdate={onUpdate} surface="phone" />);
    const toggle = screen.getByRole('switch', { name: /web-view\.settings\.media/ });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(toggle);
    expect(onUpdate).toHaveBeenCalledWith({ allowMedia: false });
  });
});
