// Separate Vite entry for the rep's view in Remote Assist mode, built by
// vite.assistDashboard.config.ts. mount() shows a live rrweb replay of the
// customer's Nexus page and sends the rep's pointer and keys back as cb_in.

import { Replayer } from 'rrweb';
import type { eventWithTime } from '@rrweb/types';
import type { AssistDashboardTransport } from '../console/supportStreamClient';
import type {
  AssistDashboardContext,
  AssistDashboardMountHandle,
} from '../console/assistDashboardLoader';
import 'rrweb/dist/style.css';
import './cobrowse.css';

const LIVE_BUFFER_MS = 100;
const MOVE_INTERVAL_MS = 50;

export function mount(
  container: HTMLElement,
  transport: AssistDashboardTransport,
  _context: AssistDashboardContext,
): AssistDashboardMountHandle {
  const stage = document.createElement('div');
  stage.className = 'cb-stage';
  const host = document.createElement('div');
  host.className = 'cb-host';
  const overlay = document.createElement('div');
  overlay.className = 'cb-overlay';
  overlay.tabIndex = 0;
  const status = document.createElement('div');
  status.className = 'cb-status';
  status.textContent = 'Waiting for the customer’s screen…';
  stage.append(host, overlay, status);
  container.appendChild(stage);

  let replayer: Replayer | null = null;
  let size = { width: 0, height: 0 };
  let receivedChars = 0;
  const startedAt = performance.now();
  const parts = new Map<number, string[]>();
  const debug = { added: 0, lastType: -1, errors: [] as string[], sent: 0, lastSent: '', batches: 0, bad: 0, replayer: () => replayer };
  (window as unknown as { __cobrowse: typeof debug }).__cobrowse = debug;

  const fit = () => {
    const wrapper = host.querySelector<HTMLElement>('.replayer-wrapper');
    if (!wrapper || !size.width || !size.height) return;
    const scale = Math.min(stage.clientWidth / size.width, stage.clientHeight / size.height);
    wrapper.style.transformOrigin = '0 0';
    wrapper.style.transform = `scale(${scale})`;
    host.style.width = `${size.width * scale}px`;
    host.style.height = `${size.height * scale}px`;
    overlay.style.width = host.style.width;
    overlay.style.height = host.style.height;
  };
  const resizeObserver = new ResizeObserver(fit);
  resizeObserver.observe(stage);

  // Events are restamped with the arrival time so playback tracks arrival, independent of clock skew and backlog.
  let lastStamp = 0;
  const addEvents = (events: eventWithTime[]) => {
    for (const raw of events) {
      lastStamp = Math.max(Date.now(), lastStamp);
      const event = { ...raw, timestamp: lastStamp } as eventWithTime;
      if (!replayer) {
        if (event.type !== 4) continue;
        replayer = new Replayer([], {
          root: host,
          liveMode: true,
          mouseTail: false,
          UNSAFE_replayCanvas: true,
          showWarning: false,
        });
        replayer.on('resize', (dim) => {
          const d = dim as { width: number; height: number };
          size = { width: d.width, height: d.height };
          fit();
        });
        replayer.startLive(Date.now() - LIVE_BUFFER_MS);
        status.remove();
      }
      try {
        replayer.addEvent(event);
        debug.added += 1;
        debug.lastType = event.type;
      } catch (err) {
        debug.errors.push(String(err).slice(0, 200));
      }
    }
  };

  const offUi = transport.onUiFrame((frame) => {
    if (frame.t !== 'cb') return;
    receivedChars += frame.d.length;
    let chunk: { i: number; n: number; c: number; p: string };
    try {
      chunk = JSON.parse(frame.d) as typeof chunk;
    } catch {
      return;
    }
    let list = parts.get(chunk.i);
    if (!list) parts.set(chunk.i, (list = []));
    list[chunk.n] = chunk.p;
    if (list.filter((p) => p !== undefined).length < chunk.c) return;
    parts.delete(chunk.i);
    try {
      debug.batches += 1;
      addEvents(JSON.parse(list.join('')) as eventWithTime[]);
    } catch {
      debug.bad += 1;
      // A malformed batch is dropped; the next full snapshot resyncs.
    }
  });
  const statsTimer = window.setInterval(() => {
    const secs = (performance.now() - startedAt) / 1000;
    console.info(`[cobrowse] received ${(receivedChars / 1024).toFixed(0)} KiB in ${secs.toFixed(0)} s (${(receivedChars / 1024 / secs).toFixed(1)} KiB/s)`);
  }, 10_000);

  const send = (msg: Record<string, unknown>) => {
    debug.sent += 1;
    debug.lastSent = String(msg.k);
    void transport.sendUiFrame({ t: 'cb_in', d: JSON.stringify(msg) }).catch(() => {});
  };
  const toCustomer = (e: MouseEvent) => {
    const rect = overlay.getBoundingClientRect();
    const scale = size.width ? rect.width / size.width : 1;
    return { x: Math.round((e.clientX - rect.left) / scale), y: Math.round((e.clientY - rect.top) / scale) };
  };
  let lastMove = 0;
  const onMove = (e: PointerEvent) => {
    const now = performance.now();
    if (now - lastMove < MOVE_INTERVAL_MS) return;
    lastMove = now;
    send({ k: 'm', ...toCustomer(e) });
  };
  const onDown = (e: PointerEvent) => {
    overlay.focus();
    send({ k: 'd', b: e.button, ...toCustomer(e) });
  };
  const onUp = (e: PointerEvent) => send({ k: 'u', b: e.button, ...toCustomer(e) });
  const onClick = (e: MouseEvent) => {
    e.preventDefault();
    send({ k: e.altKey ? 'ping' : 'c', b: e.button, ...toCustomer(e) });
  };
  const onContext = (e: MouseEvent) => {
    e.preventDefault();
    send({ k: 'c', b: 2, ...toCustomer(e) });
  };
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    send({ k: 'w', dx: Math.round(e.deltaX), dy: Math.round(e.deltaY), ...toCustomer(e) });
  };
  const onKey = (e: KeyboardEvent) => {
    const t = e.target;
    if (t instanceof HTMLElement && t !== overlay && t.closest('input,textarea,select,[contenteditable="true"]')) return;
    if (e.key === 'Tab' || e.key === 'Escape' || e.key.length === 1 || e.key === 'Backspace' || e.key === 'Enter' || e.key.startsWith('Arrow')) e.preventDefault();
    send({ k: 'key', key: e.key, code: e.code, ctrl: e.ctrlKey, shift: e.shiftKey, alt: e.altKey, meta: e.metaKey });
  };
  overlay.addEventListener('pointermove', onMove);
  overlay.addEventListener('pointerdown', onDown);
  overlay.addEventListener('pointerup', onUp);
  overlay.addEventListener('click', onClick);
  overlay.addEventListener('contextmenu', onContext);
  overlay.addEventListener('wheel', onWheel, { passive: false });
  container.ownerDocument.addEventListener('keydown', onKey);
  // Replaying a focus event focuses the replay iframe and steals the rep's keys; hand focus back to the overlay.
  const onBlur = () => window.setTimeout(() => {
    if (document.activeElement === host.querySelector('iframe')) overlay.focus({ preventScroll: true });
  }, 0);
  overlay.addEventListener('blur', onBlur);
  send({ k: 'hello' });
  const helloTimer = window.setInterval(() => { if (!replayer) send({ k: 'hello' }); }, 2000);

  let unmounted = false;
  return {
    unmount(): void {
      if (unmounted) return;
      unmounted = true;
      offUi();
      window.clearInterval(statsTimer);
      window.clearInterval(helloTimer);
      container.ownerDocument.removeEventListener('keydown', onKey);
      resizeObserver.disconnect();
      replayer?.destroy();
      stage.remove();
    },
  };
}
