// Remote Assist co-browse, customer side: records this page with rrweb and
// streams it to the rep through the local service, and replays the rep's
// pointer and keyboard input here. Requests issued while replaying rep input
// carry X-Nexus-Assist-Rep so the service applies the remote-assist denylist.

import { authFetchWithStatus } from '../api/service';

export const COBROWSE_TOPIC = 'assist/cobrowse';
const FLUSH_MS = 80;
const CHUNK_CHARS = 60_000;

interface TopicSource {
  subscribe(topic: string, listener: (data: unknown) => void): void;
  unsubscribe(topic: string, listener: (data: unknown) => void): void;
}

type RepInput =
  | { k: 'hello' }
  | { k: 'm' | 'd' | 'u' | 'c' | 'ping'; x: number; y: number; b?: number }
  | { k: 'w'; x: number; y: number; dx: number; dy: number }
  | { k: 'key'; key: string; code?: string; ctrl?: boolean; shift?: boolean; alt?: boolean; meta?: boolean };

// True while rep input is being dispatched, until the next microtask: background polls stay unmarked.
let repMarking = false;
// Set once the rep's replay asked for the page; a restarted recorder then starts at once.
let repWatching = false;

export function resetCustomerCobrowse(): void {
  repWatching = false;
}
let fetchPatched = false;

function patchFetchOnce(): void {
  if (fetchPatched) return;
  fetchPatched = true;
  const original = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    if (repMarking) {
      try {
        const url = new URL(input instanceof Request ? input.url : String(input), location.href);
        if (url.origin === location.origin) {
          const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
          headers.set('X-Nexus-Assist-Rep', '1');
          return original(input, { ...init, headers });
        }
      } catch {
        // Unparseable URL: send unmarked.
      }
    }
    return original(input, init);
  };
}

/** Starts recording and input replay; returns a stop function. */
const debug = { starts: 0, stops: 0, recording: 0, inputs: 0, lastInput: '' };
(window as unknown as { __cobrowse: typeof debug }).__cobrowse = debug;

export function startCustomerCobrowse(topics: TopicSource): () => void {
  debug.starts += 1;
  let stopped = false;
  let stopRecord: (() => void) | undefined;
  let takeFullSnapshot: ((isCheckout?: boolean) => void) | undefined;
  let buffer: unknown[] = [];
  let chunkId = 0;
  let sending = Promise.resolve();
  let sentChars = 0;
  const startedAt = performance.now();

  const post = (body: Record<string, unknown>) =>
    authFetchWithStatus('/assist/cobrowse', { method: 'POST', body }).then(() => undefined, () => undefined);

  const flush = () => {
    if (buffer.length === 0) return;
    const json = JSON.stringify(buffer);
    buffer = [];
    const id = ++chunkId;
    const count = Math.ceil(json.length / CHUNK_CHARS);
    sentChars += json.length;
    for (let i = 0; i < count; i++) {
      const part = json.slice(i * CHUNK_CHARS, (i + 1) * CHUNK_CHARS);
      sending = sending.then(() => post({ i: id, n: i, c: count, p: part }));
    }
  };
  const flushTimer = window.setInterval(flush, FLUSH_MS);
  const statsTimer = window.setInterval(() => {
    const secs = (performance.now() - startedAt) / 1000;
    console.info(`[cobrowse] sent ${(sentChars / 1024).toFixed(0)} KiB in ${secs.toFixed(0)} s (${(sentChars / 1024 / secs).toFixed(1)} KiB/s)`);
  }, 10_000);

  // Recording starts on the rep's first hello, so nothing is sent before the rep can replay it.
  const startRecording = () => void import('rrweb').then(({ record }) => {
    if (stopped || stopRecord) return;
    debug.recording += 1;
    takeFullSnapshot = record.takeFullSnapshot;
    stopRecord = record({
      emit: (event) => { buffer.push(event); },
      recordCanvas: true,
      sampling: { canvas: 2, mousemove: 100, scroll: 100, input: 'last' },
      dataURLOptions: { type: 'image/webp', quality: 0.5 },
      maskInputOptions: { password: true },
      inlineStylesheet: true,
      inlineImages: true,
    });
  });

  patchFetchOnce();
  const cursor = document.createElement('div');
  cursor.setAttribute('aria-hidden', 'true');
  cursor.style.cssText =
    'position:fixed;left:0;top:0;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;' +
    'background:#ff3b6b;border:2px solid #fff;box-shadow:0 0 6px rgba(0,0,0,.5);pointer-events:none;' +
    'z-index:2147483647;display:none;transition:transform 60ms linear;';
  document.body.appendChild(cursor);

  const at = (x: number, y: number) => document.elementFromPoint(x, y) ?? document.body;
  const mouse = (type: string, x: number, y: number, b = 0) => {
    const target = at(x, y);
    const init = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, button: b, buttons: type.endsWith('down') ? 1 : 0, view: window };
    if (type.startsWith('pointer')) target.dispatchEvent(new PointerEvent(type, { ...init, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
    else target.dispatchEvent(new MouseEvent(type, init));
    return target;
  };
  const ping = (x: number, y: number) => {
    const ring = document.createElement('div');
    ring.style.cssText =
      `position:fixed;left:${x}px;top:${y}px;width:16px;height:16px;margin:-8px 0 0 -8px;border-radius:50%;` +
      'border:3px solid #ff3b6b;pointer-events:none;z-index:2147483647;transition:transform 700ms ease-out,opacity 700ms ease-out;';
    document.body.appendChild(ring);
    requestAnimationFrame(() => { ring.style.transform = 'scale(5)'; ring.style.opacity = '0'; });
    window.setTimeout(() => ring.remove(), 800);
  };
  const scrollable = (el: Element | null, dx: number, dy: number): Element | null => {
    for (let n = el; n; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (dy !== 0 && /(auto|scroll)/.test(s.overflowY) && n.scrollHeight > n.clientHeight) return n;
      if (dx !== 0 && /(auto|scroll)/.test(s.overflowX) && n.scrollWidth > n.clientWidth) return n;
    }
    return document.scrollingElement;
  };
  const typeInto = (key: string) => {
    const el = document.activeElement;
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) || el.readOnly || el.disabled) return;
    const proto = el instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    let value = el.value;
    if (key === 'Backspace') value = value.slice(0, -1);
    else if (key.length === 1) value += key;
    else return;
    setter?.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };

  const onInput = (raw: unknown) => {
    let msg: RepInput;
    try {
      msg = (typeof raw === 'string' ? JSON.parse(raw) : raw) as RepInput;
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    debug.inputs += 1;
    debug.lastInput = msg.k;
    if (msg.k === 'hello') {
      repWatching = true;
      if (takeFullSnapshot) takeFullSnapshot(true);
      else startRecording();
      return;
    }
    repMarking = true;
    queueMicrotask(() => { repMarking = false; });
    if (msg.k === 'key') {
      const target = document.activeElement ?? document.body;
      const init = { key: msg.key, code: msg.code ?? '', ctrlKey: !!msg.ctrl, shiftKey: !!msg.shift, altKey: !!msg.alt, metaKey: !!msg.meta, bubbles: true, cancelable: true, composed: true };
      const proceed = target.dispatchEvent(new KeyboardEvent('keydown', init));
      console.info(`[cobrowse] key ${msg.key} -> ${target.tagName.toLowerCase()} handled=${!proceed}`);
      if (proceed && !msg.ctrl && !msg.meta && !msg.alt) typeInto(msg.key);
      if (proceed && msg.key === 'Enter' && target instanceof HTMLElement && (target.tagName === 'BUTTON' || target.getAttribute('role') === 'button')) target.click();
      target.dispatchEvent(new KeyboardEvent('keyup', init));
      return;
    }
    if (typeof msg.x !== 'number' || typeof msg.y !== 'number') return;
    const { x, y } = msg;
    cursor.style.display = 'block';
    cursor.style.transform = `translate(${x}px, ${y}px)`;
    switch (msg.k) {
      case 'm':
        mouse('pointermove', x, y);
        mouse('mousemove', x, y);
        break;
      case 'd': {
        mouse('pointerdown', x, y, msg.b);
        const target = mouse('mousedown', x, y, msg.b);
        const focusable = target.closest('input,textarea,select,button,[tabindex],a[href],[contenteditable="true"]');
        if (focusable instanceof HTMLElement) focusable.focus();
        else if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        break;
      }
      case 'u':
        mouse('pointerup', x, y, msg.b);
        mouse('mouseup', x, y, msg.b);
        break;
      case 'c': {
        const target = (msg.b ?? 0) === 2 ? mouse('contextmenu', x, y, 2) : mouse('click', x, y, msg.b);
        console.info(`[cobrowse] click ${x},${y} -> ${target.tagName.toLowerCase()} ${(target.textContent ?? '').trim().slice(0, 30)}`);
        break;
      }
      case 'w': {
        const target = at(x, y);
        const ok = target.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: x, clientY: y, deltaX: msg.dx, deltaY: msg.dy }));
        if (ok) scrollable(target, msg.dx, msg.dy)?.scrollBy({ left: msg.dx, top: msg.dy });
        break;
      }
      case 'ping':
        ping(x, y);
        break;
    }
  };
  topics.subscribe(COBROWSE_TOPIC, onInput);
  if (repWatching) startRecording();

  return () => {
    debug.stops += 1;
    stopped = true;
    topics.unsubscribe(COBROWSE_TOPIC, onInput);
    stopRecord?.();
    flush();
    window.clearInterval(flushTimer);
    window.clearInterval(statsTimer);
    cursor.remove();
    repMarking = false;
  };
}
