// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ASSIST_ALLOW_ATTR, ASSIST_ALLOW_SELF_ATTR, installAssistInteractionGuard } from './interactionGuard';

describe('installAssistInteractionGuard', () => {
  let removeGuard: (() => void) | null = null;
  let host: HTMLDivElement | null = null;

  afterEach(() => {
    removeGuard?.();
    removeGuard = null;
    host?.remove();
    host = null;
  });

  it('blocks all mutating pointer, mouse, touch, drag, input, wheel-on-control, contextmenu, and keydown events outside data-assist-allow', () => {
    host = document.createElement('div');
    const mutatingBtn = document.createElement('button');
    mutatingBtn.textContent = 'Apply';
    const allowedBtn = document.createElement('button');
    allowedBtn.setAttribute(ASSIST_ALLOW_ATTR, 'true');
    allowedBtn.textContent = 'Navigate';
    const backdrop = document.createElement('div');
    backdrop.setAttribute(ASSIST_ALLOW_SELF_ATTR, 'true');
    const insideBackdropBtn = document.createElement('button');
    insideBackdropBtn.textContent = 'InsideDialog';
    backdrop.appendChild(insideBackdropBtn);
    const scrollBox = document.createElement('div');
    host.append(mutatingBtn, allowedBtn, backdrop, scrollBox);
    document.body.appendChild(host);

    const mutatingSpy = vi.fn();
    const allowedSpy = vi.fn();
    const backdropSpy = vi.fn();
    const insideBackdropSpy = vi.fn();
    const keySpy = vi.fn();

    for (const type of ['pointerdown', 'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu', 'dragstart', 'drop', 'touchstart', 'beforeinput', 'input', 'change', 'paste', 'cut']) {
      mutatingBtn.addEventListener(type, mutatingSpy);
    }
    allowedBtn.addEventListener('click', allowedSpy);
    allowedBtn.addEventListener('contextmenu', allowedSpy);
    backdrop.addEventListener('click', backdropSpy);
    insideBackdropBtn.addEventListener('click', insideBackdropSpy);
    window.addEventListener('keydown', keySpy);

    removeGuard = installAssistInteractionGuard(() => true);

    for (const type of ['pointerdown', 'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu', 'dragstart', 'drop', 'touchstart', 'beforeinput', 'input', 'change', 'paste', 'cut']) {
      const ev = new Event(type, { bubbles: true, cancelable: true });
      mutatingBtn.dispatchEvent(ev);
      expect(ev.defaultPrevented, `${type} should be prevented`).toBe(true);
    }
    expect(mutatingSpy).not.toHaveBeenCalled();

    // Allowed button receives click, but contextmenu is STILL blocked even on allowed sites.
    const allowedClick = new MouseEvent('click', { bubbles: true, cancelable: true });
    allowedBtn.dispatchEvent(allowedClick);
    expect(allowedClick.defaultPrevented).toBe(false);
    expect(allowedSpy).toHaveBeenCalledTimes(1);

    const allowedCtx = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    allowedBtn.dispatchEvent(allowedCtx);
    expect(allowedCtx.defaultPrevented).toBe(true);
    expect(allowedSpy).toHaveBeenCalledTimes(1);

    // data-assist-allow-self allows direct clicks on backdrop, but blocks children inside it.
    backdrop.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(backdropSpy).toHaveBeenCalledTimes(1);
    insideBackdropBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(insideBackdropSpy).not.toHaveBeenCalled();

    // Wheel is blocked on controls, allowed on plain scroll containers.
    const wheelControl = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 10 });
    mutatingBtn.dispatchEvent(wheelControl);
    expect(wheelControl.defaultPrevented).toBe(true);
    const wheelScroll = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 10 });
    scrollBox.dispatchEvent(wheelScroll);
    expect(wheelScroll.defaultPrevented).toBe(false);

    // Keydown: Tab, Escape, and ArrowDown on non-control are allowed; Enter, Cmd+Z, and ArrowUp on control are blocked.
    const tabEv = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    mutatingBtn.dispatchEvent(tabEv);
    expect(tabEv.defaultPrevented).toBe(false);

    const escEv = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    mutatingBtn.dispatchEvent(escEv);
    expect(escEv.defaultPrevented).toBe(false);

    const scrollArrow = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
    scrollBox.dispatchEvent(scrollArrow);
    expect(scrollArrow.defaultPrevented).toBe(false);

    const controlArrow = new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true });
    mutatingBtn.dispatchEvent(controlArrow);
    expect(controlArrow.defaultPrevented).toBe(true);

    const undoKey = new KeyboardEvent('keydown', { key: 'z', metaKey: true, bubbles: true, cancelable: true });
    scrollBox.dispatchEvent(undoKey);
    expect(undoKey.defaultPrevented).toBe(true);

    // Removing the guard restores normal behavior.
    removeGuard();
    removeGuard = null;
    mutatingBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(mutatingSpy).toHaveBeenCalledTimes(1);

    window.removeEventListener('keydown', keySpy);
  });
});
