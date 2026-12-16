// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ASSIST_ALLOW_ATTR,
  ASSIST_ALLOW_DOWNLOAD_ATTR,
  ASSIST_ALLOW_SELF_ATTR,
  ASSIST_OUTSIDE_DISMISS_EVENT,
  installAssistInteractionGuard,
} from './interactionGuard';

const ALL_BLOCKED_TYPES = [
  'pointerdown',
  'pointerup',
  'pointercancel',
  'mousedown',
  'mouseup',
  'click',
  'dblclick',
  'auxclick',
  'contextmenu',
  'dragstart',
  'dragenter',
  'dragover',
  'drop',
  'touchstart',
  'touchend',
  'touchcancel',
  'beforeinput',
  'input',
  'change',
  'paste',
  'cut',
  'keyup',
  'keypress',
  'submit',
  'reset',
  'compositionstart',
  'compositionupdate',
  'compositionend',
];

describe('installAssistInteractionGuard', () => {
  let removeGuard: (() => void) | null = null;
  let host: HTMLDivElement | null = null;

  afterEach(() => {
    removeGuard?.();
    removeGuard = null;
    host?.remove();
    host = null;
  });

  it('blocks all mutating events on window capture, blocks shortcuts on allowed targets, leaves touchmove unblocked, and dispatches outside-dismiss', () => {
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

    // Install guard BEFORE attaching any component/window capture listeners (as entry.tsx does).
    removeGuard = installAssistInteractionGuard(() => true);

    const mutatingSpy = vi.fn();
    const windowCaptureSpy = vi.fn();
    const allowedSpy = vi.fn();
    const backdropSpy = vi.fn();
    const insideBackdropSpy = vi.fn();
    const keySpy = vi.fn();
    const touchMoveSpy = vi.fn();
    const dismissSpy = vi.fn();

    for (const type of ALL_BLOCKED_TYPES) {
      mutatingBtn.addEventListener(type, mutatingSpy);
    }
    window.addEventListener('pointerdown', windowCaptureSpy, true);
    allowedBtn.addEventListener('click', allowedSpy);
    allowedBtn.addEventListener('contextmenu', allowedSpy);
    backdrop.addEventListener('click', backdropSpy);
    insideBackdropBtn.addEventListener('click', insideBackdropSpy);
    window.addEventListener('keydown', keySpy);
    scrollBox.addEventListener('touchmove', touchMoveSpy);
    document.addEventListener(ASSIST_OUTSIDE_DISMISS_EVENT, dismissSpy);

    for (const type of ALL_BLOCKED_TYPES) {
      const ev = new Event(type, { bubbles: true, cancelable: true });
      mutatingBtn.dispatchEvent(ev);
      expect(ev.defaultPrevented, `${type} should be prevented`).toBe(true);
    }
    expect(mutatingSpy).not.toHaveBeenCalled();
    // Window capture listener installed after guard must not pre-empt or see blocked pointerdown.
    expect(windowCaptureSpy).not.toHaveBeenCalled();
    // Blocked pointerdown and mousedown each dispatched outside-dismiss without unblocking mutatingBtn.
    expect(dismissSpy).toHaveBeenCalledTimes(2);

    // touchstart on a non-control scroll container does NOT preventDefault (native panning works),
    // while still stopping propagation to app handlers and dispatching outside-dismiss.
    const touchStartScrollSpy = vi.fn();
    scrollBox.addEventListener('touchstart', touchStartScrollSpy);
    const touchStartScrollEv = new Event('touchstart', { bubbles: true, cancelable: true });
    scrollBox.dispatchEvent(touchStartScrollEv);
    expect(touchStartScrollEv.defaultPrevented).toBe(false);
    expect(touchStartScrollSpy).not.toHaveBeenCalled();
    expect(dismissSpy).toHaveBeenCalledTimes(3);

    // touchmove stays unblocked for touch scrolling.
    const touchMoveEv = new Event('touchmove', { bubbles: true, cancelable: true });
    scrollBox.dispatchEvent(touchMoveEv);
    expect(touchMoveEv.defaultPrevented).toBe(false);
    expect(touchMoveSpy).toHaveBeenCalledTimes(1);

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

    // Keydown on allowed target: unmodified Enter/Space/ArrowDown/Tab/Escape allowed;
    // Cmd+K, Ctrl+K, /, Alt+K, Cmd+Z blocked even when focus is on an allowed element.
    for (const allowedKey of ['Enter', ' ', 'ArrowDown', 'Tab', 'Escape']) {
      const ev = new KeyboardEvent('keydown', { key: allowedKey, bubbles: true, cancelable: true });
      allowedBtn.dispatchEvent(ev);
      expect(ev.defaultPrevented, `${allowedKey} on allowed target should not be prevented`).toBe(false);
    }
    for (const blockedInit of [
      { key: 'k', metaKey: true },
      { key: 'k', ctrlKey: true },
      { key: 'k', altKey: true },
      { key: '/' },
      { key: 'z', metaKey: true },
      { key: 'z', ctrlKey: true },
    ]) {
      const ev = new KeyboardEvent('keydown', { ...blockedInit, bubbles: true, cancelable: true });
      allowedBtn.dispatchEvent(ev);
      expect(ev.defaultPrevented, `Shortcut ${JSON.stringify(blockedInit)} on allowed target should be prevented`).toBe(true);
    }

    // Keydown on non-allowed targets: ArrowDown on scroll container allowed; ArrowUp on control blocked.
    const scrollArrow = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
    scrollBox.dispatchEvent(scrollArrow);
    expect(scrollArrow.defaultPrevented).toBe(false);

    const controlArrow = new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true });
    mutatingBtn.dispatchEvent(controlArrow);
    expect(controlArrow.defaultPrevented).toBe(true);

    // Programmatic download anchor: allowed ONLY when it is an <a download href="blob:...">
    // with ASSIST_ALLOW_DOWNLOAD_ATTR. Unmarked anchors, non-blob hrefs, and non-anchors stay blocked.
    const allowedAnchor = document.createElement('a');
    allowedAnchor.href = 'blob:http://localhost/support-bundle';
    allowedAnchor.download = 'bundle.zip';
    allowedAnchor.setAttribute(ASSIST_ALLOW_DOWNLOAD_ATTR, 'true');
    const unmarkedAnchor = document.createElement('a');
    unmarkedAnchor.href = 'blob:http://localhost/other';
    unmarkedAnchor.download = 'other.zip';
    const httpsAnchor = document.createElement('a');
    httpsAnchor.href = 'https://evil.example/file.zip';
    httpsAnchor.download = 'evil.zip';
    httpsAnchor.setAttribute(ASSIST_ALLOW_DOWNLOAD_ATTR, 'true');
    const markedBtn = document.createElement('button');
    markedBtn.setAttribute(ASSIST_ALLOW_DOWNLOAD_ATTR, 'true');
    document.body.append(allowedAnchor, unmarkedAnchor, httpsAnchor, markedBtn);

    const allowedAnchorClick = new MouseEvent('click', { bubbles: true, cancelable: true });
    allowedAnchor.dispatchEvent(allowedAnchorClick);
    expect(allowedAnchorClick.defaultPrevented).toBe(false);

    const unmarkedAnchorClick = new MouseEvent('click', { bubbles: true, cancelable: true });
    unmarkedAnchor.dispatchEvent(unmarkedAnchorClick);
    expect(unmarkedAnchorClick.defaultPrevented).toBe(true);

    const httpsAnchorClick = new MouseEvent('click', { bubbles: true, cancelable: true });
    httpsAnchor.dispatchEvent(httpsAnchorClick);
    expect(httpsAnchorClick.defaultPrevented).toBe(true);

    const markedBtnClick = new MouseEvent('click', { bubbles: true, cancelable: true });
    markedBtn.dispatchEvent(markedBtnClick);
    expect(markedBtnClick.defaultPrevented).toBe(true);

    // Removing the guard restores normal behavior.
    removeGuard();
    removeGuard = null;
    mutatingBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(mutatingSpy).toHaveBeenCalledTimes(1);

    window.removeEventListener('pointerdown', windowCaptureSpy, true);
    window.removeEventListener('keydown', keySpy);
    document.removeEventListener(ASSIST_OUTSIDE_DISMISS_EVENT, dismissSpy);
  });
});
