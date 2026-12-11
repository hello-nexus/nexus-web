import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../../lib/i18n';
import en from '../../../locales/en.json';
import { ViewPuck } from './ViewPuck';

beforeAll(() => {
  // jsdom has no layout and no ResizeObserver.
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} });
});
afterEach(() => { document.body.innerHTML = ''; });

function pane(): HTMLElement {
  const p = document.createElement('div');
  const frame = document.createElement('iframe');
  p.appendChild(frame);
  document.body.appendChild(p);
  p.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 700, right: 400, bottom: 700, x: 0, y: 0, toJSON: () => ({}) });
  frame.getBoundingClientRect = () => ({ left: 100, top: 100, width: 200, height: 400, right: 300, bottom: 500, x: 100, y: 100, toJSON: () => ({}) });
  return p;
}

function setup(onCommit = vi.fn(), povX = 0, povY = 0) {
  const p = pane();
  render(
    <I18nProvider initialLanguage="en" initialTranslations={en}>
      <ViewPuck pane={p} widgetId="w" povX={povX} povY={povY} onCommit={onCommit} />
    </I18nProvider>,
  );
  return { onCommit, p };
}

describe('ViewPuck', () => {
  it('is a labeled button with no text, over the middle of the canvas for a straight-on eye', () => {
    setup();
    const puck = screen.getByRole('button', { name: 'Move the viewpoint' });
    expect(puck.textContent).toBe('');
    expect(puck.style.left).toBe('200px');
    expect(puck.style.top).toBe('300px');
  });

  it('sits right of and above the middle for an eye to the right and up', () => {
    setup(vi.fn(), 2, 1.25);
    const puck = screen.getByRole('button', { name: 'Move the viewpoint' });
    expect(Number.parseFloat(puck.style.left)).toBeGreaterThan(200);
    expect(Number.parseFloat(puck.style.top)).toBeLessThan(300);
  });

  it('moves the eye while dragged and saves it once, on release', () => {
    const { onCommit } = setup();
    const puck = screen.getByRole('button', { name: 'Move the viewpoint' });
    puck.setPointerCapture = vi.fn();
    fireEvent.pointerDown(puck, { pointerId: 1, clientX: 200, clientY: 300 });
    fireEvent.pointerMove(puck, { pointerId: 1, clientX: 300, clientY: 100 });
    expect(onCommit).not.toHaveBeenCalled();
    act(() => { fireEvent.pointerUp(puck, { pointerId: 1 }); });
    expect(onCommit).toHaveBeenCalledTimes(1);
    const [x, y] = onCommit.mock.calls[0];
    expect(x).toBeGreaterThan(3.9);
    expect(y).toBeGreaterThan(2.4);
  });

  it('nudges with the arrow keys and saves each step', () => {
    const { onCommit } = setup();
    const puck = screen.getByRole('button', { name: 'Move the viewpoint' });
    fireEvent.keyDown(puck, { key: 'ArrowLeft' });
    expect(onCommit).toHaveBeenCalledWith(-0.25, 0);
  });
});
