import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ACTOR_HEADER, getInputSource, startAttribution } from './attribution';
import { pushModalStackEntry, resetModalStackForTests } from '../../components/common/Overlay/modalStack';
import { fireEvent, render } from '@testing-library/react';
import { ConfirmModal } from '../../components/common/ConfirmModal/ConfirmModal';
import { HotkeyInput } from '../../panel/widgets/deck/HotkeyInput';
import { createReplayer, REP_POINTER_ID, type Replayer } from './replay';

// jsdom has no layout, so the point-to-element lookup is a test-owned table.
let hit: Element | null = null;
const click = (r: Replayer) => { r.handle({ kind: 'down', x: 5, y: 5 }); r.handle({ kind: 'up', x: 5, y: 5 }); r.handle({ kind: 'click', x: 5, y: 5 }); };

vi.mock('../../lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

describe('rep input replay', () => {
  let replayer: Replayer;
  let stopAttribution: () => void;
  let fetched: Array<{ url: string; actor: string | null }>;
  let baseFetch: typeof window.fetch;
  const trusted = new WeakSet<Event>();

  beforeEach(() => {
    document.body.innerHTML = '';
    hit = null;
    document.elementFromPoint = () => hit;
    fetched = [];
    baseFetch = window.fetch;
    window.fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      fetched.push({ url: String(input), actor: new Headers(init?.headers).get(ACTOR_HEADER) });
      return Promise.resolve(new Response('{}'));
    }) as unknown as typeof window.fetch;
    stopAttribution = startAttribution({ isTrusted: (e) => trusted.has(e) });
    replayer = createReplayer();
  });

  afterEach(() => {
    replayer.destroy();
    stopAttribution();
    window.fetch = baseFetch;
    vi.useRealTimers();
  });

  it('runs a button handler on a replayed click', () => {
    const button = document.createElement('button');
    const onClick = vi.fn();
    button.addEventListener('click', onClick);
    document.body.append(button);
    hit = button;
    click(replayer);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onClick.mock.calls[0][0].isTrusted).toBe(false);
  });

  it('marks fetches after a replayed click, including one from a timer, and not after the customer\'s own click', async () => {
    vi.useFakeTimers();
    const button = document.createElement('button');
    button.addEventListener('click', () => {
      void fetch('/sync');
      setTimeout(() => { void fetch('/debounced'); }, 300);
    });
    document.body.append(button);
    hit = button;
    click(replayer);
    vi.advanceTimersByTime(400);
    expect(fetched.map((f) => [f.url, f.actor])).toEqual([['/sync', 'rep'], ['/debounced', 'rep']]);

    const down = new MouseEvent('pointerdown', { bubbles: true });
    trusted.add(down);
    document.body.dispatchEvent(down);
    expect(getInputSource()).toBe('customer');
    await fetch('/own');
    expect(fetched.at(-1)).toEqual({ url: '/own', actor: null });
  });

  it('drops pointer input aimed at a no-rep control and its mark stays off', async () => {
    const wrap = document.createElement('div');
    wrap.setAttribute('data-assist-no-rep', '');
    const button = document.createElement('button');
    wrap.append(button);
    document.body.append(wrap);
    const onClick = vi.fn();
    const onDown = vi.fn();
    button.addEventListener('click', onClick);
    button.addEventListener('pointerdown', onDown);
    hit = button;
    click(replayer);
    replayer.handle({ kind: 'move', x: 5, y: 5 });
    replayer.handle({ kind: 'contextmenu', x: 5, y: 5 });
    replayer.handle({ kind: 'wheel', x: 5, y: 5, dy: 40 });
    expect(onClick).not.toHaveBeenCalled();
    expect(onDown).not.toHaveBeenCalled();
    expect(getInputSource()).toBe('customer');
    await fetch('/x');
    expect(fetched[0].actor).toBeNull();
  });

  it('drops a click whose press was on a no-rep control even if the pointer moved off', () => {
    const blocked = document.createElement('button');
    blocked.setAttribute('data-assist-no-rep', '');
    const open = document.createElement('button');
    const onClick = vi.fn();
    open.addEventListener('click', onClick);
    document.body.append(blocked, open);
    hit = blocked;
    replayer.handle({ kind: 'down', x: 1, y: 1 });
    hit = open;
    replayer.handle({ kind: 'up', x: 9, y: 9 });
    replayer.handle({ kind: 'click', x: 9, y: 9 });
    expect(onClick).not.toHaveBeenCalled();
  });

  it('drops keys and text for a focused element inside a no-rep control', () => {
    const wrap = document.createElement('div');
    wrap.setAttribute('data-assist-no-rep', '');
    const input = document.createElement('input');
    wrap.append(input);
    document.body.append(wrap);
    input.focus();
    const onKey = vi.fn();
    input.addEventListener('keydown', onKey);
    replayer.handle({ kind: 'keydown', key: 'a', code: 'KeyA' });
    replayer.handle({ kind: 'text', text: 'abc' });
    expect(onKey).not.toHaveBeenCalled();
    expect(input.value).toBe('');
  });

  it('closes the topmost dialog on Escape but sends no key event into a no-rep region', () => {
    const wrap = document.createElement('div');
    wrap.setAttribute('data-assist-no-rep', '');
    const input = document.createElement('input');
    wrap.append(input);
    document.body.append(wrap);
    input.focus();
    const onKey = vi.fn();
    input.addEventListener('keydown', onKey);
    const onEscape = vi.fn(() => true);
    pushModalStackEntry({ id: 'm', containerRef: { current: wrap }, trapFocus: false, onEscape, onEnter: () => true });
    replayer.handle({ kind: 'keydown', key: 'Escape', code: 'KeyQ', mods: 8 });
    replayer.handle({ kind: 'keydown', key: 'Enter', code: 'Enter' });
    replayer.handle({ kind: 'keydown', key: 'Escape', code: 'Escape', mods: 2 });
    expect(onEscape).toHaveBeenCalledTimes(1);
    expect(onKey).not.toHaveBeenCalled();
    resetModalStackForTests();
  });

  it('never lets a forged Escape record a hotkey in a blocked field', () => {
    const onChange = vi.fn();
    const wrap = document.createElement('div');
    wrap.setAttribute('data-assist-no-rep', '');
    document.body.append(wrap);
    const { unmount } = render(<HotkeyInput value="" onChange={onChange} />, { container: wrap });
    const field = wrap.querySelector('button') as HTMLButtonElement;
    fireEvent.click(field);
    field.focus();
    replayer.handle({ kind: 'keydown', key: 'Escape', code: 'KeyQ', mods: 8 });
    replayer.handle({ kind: 'keydown', key: 'a', code: 'KeyA' });
    expect(onChange).not.toHaveBeenCalled();
    unmount();
  });

  it('drops a rep Enter on a blocked dialog Cancel and never runs confirm', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    const { getByText, unmount } = render(<ConfirmModal open noRep title="T" message="M" onConfirm={onConfirm} onCancel={onCancel} />);
    const cancel = getByText('confirm.cancel').closest('button') as HTMLElement;
    expect(document.activeElement).toBe(cancel);
    replayer.handle({ kind: 'keydown', key: 'Enter', code: 'Enter' });
    replayer.handle({ kind: 'keyup', key: 'Enter', code: 'Enter' });
    replayer.handle({ kind: 'keydown', key: ' ', code: 'Space' });
    replayer.handle({ kind: 'keyup', key: ' ', code: 'Space' });
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
    hit = cancel;
    click(replayer);
    expect(onCancel).toHaveBeenCalledTimes(1);
    unmount();
  });

  it('skips the modal stack Enter action while the rep is the input source and the dialog is blocked', () => {
    const onConfirm = vi.fn();
    const { unmount } = render(<ConfirmModal open noRep title="T" message="M" onConfirm={onConfirm} onCancel={() => {}} />);
    replayer.handle({ kind: 'move', x: 1, y: 1 });
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(onConfirm).not.toHaveBeenCalled();
    unmount();
  });

  it('clicks only the dismiss control inside a no-rep dialog', () => {
    const dialog = document.createElement('div');
    dialog.setAttribute('data-assist-no-rep', '');
    const close = document.createElement('button');
    close.setAttribute('data-assist-rep-dismiss', '');
    const other = document.createElement('button');
    dialog.append(close, other);
    document.body.append(dialog);
    const onClose = vi.fn();
    const onOther = vi.fn();
    close.addEventListener('click', onClose);
    other.addEventListener('click', onOther);
    hit = other;
    click(replayer);
    hit = close;
    click(replayer);
    expect(onOther).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('types into the focused field at the caret and handles Backspace', () => {
    const input = document.createElement('input');
    document.body.append(input);
    input.focus();
    const onInput = vi.fn();
    input.addEventListener('input', onInput);
    replayer.handle({ kind: 'text', text: 'helo' });
    input.setSelectionRange(3, 3);
    replayer.handle({ kind: 'text', text: 'l' });
    expect(input.value).toBe('hello');
    replayer.handle({ kind: 'keydown', key: 'Backspace', code: 'Backspace' });
    expect(input.value).toBe('helo');
    expect(onInput).toHaveBeenCalledTimes(3);
  });

  it('sets a range input from the x position and fires input then change', () => {
    const range = document.createElement('input');
    range.type = 'range';
    range.min = '0';
    range.max = '100';
    range.getBoundingClientRect = () => ({ left: 100, width: 200, right: 300, top: 0, bottom: 10, height: 10, x: 100, y: 0, toJSON() {} });
    document.body.append(range);
    const events: string[] = [];
    range.addEventListener('input', () => events.push('input'));
    range.addEventListener('change', () => events.push('change'));
    hit = range;
    range.value = '10';
    replayer.handle({ kind: 'down', x: 200, y: 5 });
    expect(range.value).toBe('50');
    replayer.handle({ kind: 'move', x: 250, y: 5 });
    expect(range.value).toBe('75');
    replayer.handle({ kind: 'up', x: 250, y: 5 });
    expect(events).toEqual(['input', 'input', 'change']);
  });

  it('steps a focused select with the arrow keys', () => {
    const select = document.createElement('select');
    select.innerHTML = '<option>a</option><option>b</option><option>c</option>';
    document.body.append(select);
    select.focus();
    const onChange = vi.fn();
    select.addEventListener('change', onChange);
    replayer.handle({ kind: 'keydown', key: 'ArrowDown', code: 'ArrowDown' });
    expect(select.value).toBe('b');
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('routes a drag to the element that captured the replayed pointer', () => {
    const thumb = document.createElement('div');
    const other = document.createElement('div');
    document.body.append(thumb, other);
    thumb.addEventListener('pointerdown', () => thumb.setPointerCapture(REP_POINTER_ID));
    const onMove = vi.fn();
    thumb.addEventListener('pointermove', onMove);
    hit = thumb;
    replayer.handle({ kind: 'down', x: 1, y: 1 });
    expect(thumb.hasPointerCapture(REP_POINTER_ID)).toBe(true);
    hit = other;
    replayer.handle({ kind: 'move', x: 50, y: 1 });
    expect(onMove).toHaveBeenCalledTimes(1);
    replayer.handle({ kind: 'up', x: 50, y: 1 });
    expect(thumb.hasPointerCapture(REP_POINTER_ID)).toBe(false);
  });

  it('scrolls the nearest scrollable ancestor on wheel', () => {
    const box = document.createElement('div');
    box.style.overflowY = 'auto';
    Object.defineProperty(box, 'scrollHeight', { value: 500 });
    Object.defineProperty(box, 'clientHeight', { value: 100 });
    const scrollBy = vi.fn();
    box.scrollBy = scrollBy as unknown as typeof box.scrollBy;
    const inner = document.createElement('span');
    box.append(inner);
    document.body.append(box);
    hit = inner;
    replayer.handle({ kind: 'wheel', x: 5, y: 5, dy: 120 });
    expect(scrollBy).toHaveBeenCalledWith({ left: 0, top: 120, behavior: 'instant' });
  });

  it('runs hover handlers through mouseover when the pointer moves onto an element', () => {
    const a = document.createElement('div');
    const b = document.createElement('div');
    document.body.append(a, b);
    const over = vi.fn();
    b.addEventListener('mouseover', over);
    hit = a;
    replayer.handle({ kind: 'move', x: 1, y: 1 });
    hit = b;
    replayer.handle({ kind: 'move', x: 9, y: 9 });
    expect(over).toHaveBeenCalledTimes(1);
  });

  it('does not let a replayed click leave Nexus through an external link', () => {
    const link = document.createElement('a');
    link.href = 'https://example.com/';
    document.body.append(link);
    let prevented = false;
    document.body.addEventListener('click', (e) => { prevented = e.defaultPrevented; });
    hit = link;
    replayer.handle({ kind: 'click', x: 1, y: 1 });
    expect(prevented).toBe(true);
  });

  it('does not let a replayed Enter on a focused external link leave Nexus either', () => {
    const link = document.createElement('a');
    link.href = 'https://example.com/';
    document.body.append(link);
    link.focus();
    let prevented = false;
    document.body.addEventListener('click', (e) => { prevented = e.defaultPrevented; });
    replayer.handle({ kind: 'keydown', key: 'Enter', code: 'Enter' });
    expect(prevented).toBe(true);
  });
});
