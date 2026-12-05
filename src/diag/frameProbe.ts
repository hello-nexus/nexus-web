// NEX-664 throwaway diagnostic, never landed. Posts frame health from the panel
// page through /diagnostics/client-mem, and carries the A/B switch for the
// RemoteTree subscription memo.
import { postService } from '../api/service';
import type { RemoteReceiver } from '@remote-dom/core/receivers';

const SAMPLE_MS = 30_000;
const MEMO_KEY = 'nex664.memo';

// ?memo=0 turns the fix off, ?memo=1 turns it back on. The choice is stored so it
// survives the /panel to /panel/<deviceId> redirect that drops the query.
function readMemoEnabled(): boolean {
  try {
    const param = new URLSearchParams(window.location.search).get('memo');
    if (param === '0' || param === '1') localStorage.setItem(MEMO_KEY, param);
    return localStorage.getItem(MEMO_KEY) !== '0';
  } catch {
    return true;
  }
}

export const memoEnabled = readMemoEnabled();

const receivers = new Set<RemoteReceiver>();
export function trackReceiver(r: RemoteReceiver): () => void {
  receivers.add(r);
  return () => { receivers.delete(r); };
}

let msgs = 0;
let bytes = 0;
// Sizing every message would perturb the thing measured, so one in 16 is sized and scaled.
export function noteSandboxMessage(data: unknown): void {
  msgs += 1;
  if (msgs % 16 === 0) {
    try { bytes += JSON.stringify(data).length * 16; } catch { /* unsizable */ }
  }
}

function countSprites(receiver: RemoteReceiver): number {
  let n = 0;
  const walk = (children: ReadonlyArray<{ children?: unknown; element?: unknown }>) => {
    for (const c of children) {
      if (c.element === 'ui-sprite') n += 1;
      if (Array.isArray(c.children)) walk(c.children);
    }
  };
  walk(receiver.root.children as never);
  return n;
}

export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}

export interface FrameWindow {
  deltas: number[];
  longTasks: number;
  longTaskMs: number;
  sprites: number;
  msgs: number;
  kb: number;
  memo: boolean;
}

// Two compact strings sized to fit the service's 64 char cap on the two
// free-text fields it logs (surface and transport).
export function formatProbe(w: FrameWindow): { surface: string; transport: string } {
  const s = [...w.deltas].sort((a, b) => a - b);
  const f = (v: number) => v.toFixed(1);
  const o33 = s.filter((d) => d > 33).length;
  const o50 = s.filter((d) => d > 50).length;
  return {
    surface: `fp p50=${f(percentile(s, 0.5))} p95=${f(percentile(s, 0.95))} p99=${f(percentile(s, 0.99))} o33=${o33} o50=${o50} n=${s.length}`,
    transport: `lt=${w.longTasks}/${Math.round(w.longTaskMs)}ms spr=${w.sprites} msg=${w.msgs} kb=${w.kb} memo=${w.memo ? 1 : 0}`,
  };
}

export function initFrameProbe(): void {
  if (typeof performance === 'undefined' || typeof requestAnimationFrame === 'undefined') return;
  const startedAt = performance.now();
  let deltas: number[] = [];
  let last = 0;
  let longTasks = 0;
  let longTaskMs = 0;

  const frame = (t: number) => {
    if (last) deltas.push(t - last);
    last = t;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  // A backgrounded page pauses rAF; the gap after it is not a slow frame.
  document.addEventListener('visibilitychange', () => { last = 0; });

  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) { longTasks += 1; longTaskMs += e.duration; }
    }).observe({ entryTypes: ['longtask'] });
  } catch { /* longtask unsupported */ }

  setInterval(() => {
    let sprites = 0;
    receivers.forEach((r) => { sprites += countSprites(r); });
    const { surface, transport } = formatProbe({
      deltas, longTasks, longTaskMs, sprites, msgs, kb: Math.round(bytes / 1024), memo: memoEnabled,
    });
    deltas = [];
    longTasks = 0;
    longTaskMs = 0;
    msgs = 0;
    bytes = 0;
    void postService('/diagnostics/client-mem', {
      source: 'renderer',
      surface,
      transport,
      ageMin: Math.round((performance.now() - startedAt) / 60_000),
      viewportW: window.innerWidth,
      viewportH: window.innerHeight,
      dpr: window.devicePixelRatio,
    });
  }, SAMPLE_MS);
}
