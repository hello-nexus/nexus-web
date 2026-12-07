// NEX-664 throwaway diagnostic, never landed. Posts frame health from the panel
// page through /diagnostics/client-mem.
import { postService } from '../api/service';
import type { RemoteReceiver } from '@remote-dom/core/receivers';
import { decodedStats, heldImage } from '../sandbox/ui/decodedImages';
import { cellCount } from '../sandbox/ui/spriteCell';

const SAMPLE_MS = 30_000;

// Module-load decision: the phase wrappers in the sandbox components consult it,
// and they load before initFrameProbe runs.
export const DIAG_ON = typeof window !== 'undefined' && /^\/(panel|touch)/.test(window.location.pathname);

// ?nexdiag=a,b enables suspect toggles in a dev-tools build (remembered for the
// tab in sessionStorage so a reload keeps them; ?nexdiag= clears). Each toggle
// removes one sprite style or step so one slot can A/B the suspects:
//   nowillchange  drop will-change on every sprite (no forced compositor layer)
//   noflat        translate() instead of translate3d()
//   noopacity     drop sprite opacity
//   nopixelated   drop image-rendering: pixelated
//   nobg          drop the sprite background image (layers stay, no image)
//   nodecode      skip the decode-before-swap hold; the new src paints at once
//   freezesrc     a sprite keeps the first src it ever had (no src churn)
//   nosprite      render no sprites at all
//   nobig         hide sprites covering over a quarter of the viewport
//   nosmall       hide every sprite that is not big
//   bgnative      paint sprites unscaled (tiny) to test whether the scaled paint is the cost
//   cellimg       show each cell as its own cropped, cached small image (blob URL)
//   bgsprite      paint sprites as a CSS background (the old path); the default draws each cell into a canvas
//   xfscale       size each sprite at its native cell and scale it by transform
export const KNOWN_TOGGLES = [
  'nowillchange', 'noflat', 'noopacity', 'nopixelated', 'nobg', 'nodecode', 'freezesrc', 'nosprite', 'nobig', 'nosmall', 'xfscale', 'bgsprite', 'bgnative', 'cellimg',
] as const;

export function parseToggles(raw: string | null | undefined): Set<string> {
  const out = new Set<string>();
  for (const t of (raw ?? '').split(',')) {
    const name = t.trim().toLowerCase();
    if ((KNOWN_TOGGLES as readonly string[]).includes(name)) out.add(name);
  }
  return out;
}

function readToggles(): Set<string> {
  if (!DIAG_ON || typeof __DEV_TOOLS__ === 'undefined' || !__DEV_TOOLS__) return new Set();
  let raw: string | null = null;
  try {
    raw = new URLSearchParams(window.location.search).get('nexdiag');
    if (raw !== null) sessionStorage.setItem('nexdiag', raw);
    else raw = sessionStorage.getItem('nexdiag');
  } catch { /* storage blocked */ }
  return parseToggles(raw);
}
export const toggles: ReadonlySet<string> = readToggles();
export const spriteMode = toggles.has('cellimg') ? 'cellimg' : toggles.has('bgsprite') ? 'bgsprite' : 'canvas';

// Phase accounting is self time: a span nested in another (a React render
// flushed in a microtask inside the message span) is subtracted from its parent.
export type Phase = 'msg' | 'rnd' | 'spr' | 'img';
const acc: Record<Phase, number> = { msg: 0, rnd: 0, spr: 0, img: 0 };
const childAcc: number[] = [0];
let depth = 0;

export const counters = {
  nMsg: 0, nRnd: 0, nSpr: 0,
  qSum: 0, qMax: 0,
  imgNew: 0, imgHit: 0, imgChg: 0, imgTimeout: 0, decN: 0, decMs: 0, decFail: 0,
  waterSrc: 0,
};

export function diagBegin(): number {
  if (!DIAG_ON) return 0;
  depth += 1;
  childAcc[depth] = 0;
  return performance.now();
}

export function diagEnd(phase: Phase, t0: number): void {
  if (!DIAG_ON || t0 === 0) return;
  const total = performance.now() - t0;
  acc[phase] += total - (childAcc[depth] ?? 0);
  depth -= 1;
  childAcc[depth] = (childAcc[depth] ?? 0) + total;
}

/** A function component whose own render body is timed into `phase`; a no-op wrapper when the probe is off. */
export function timedRender<P, R>(phase: Phase, countKey: 'nRnd' | 'nSpr', fn: (p: P) => R): (p: P) => R {
  if (!DIAG_ON) return fn;
  return (p: P) => {
    const t0 = diagBegin();
    try { return fn(p); } finally { counters[countKey] += 1; diagEnd(phase, t0); }
  };
}

/** Marks the start of the sandbox port message listeners; the matching end is diagMsgEnd. */
let msgT0 = 0;
export function diagMsgStart(e: { timeStamp?: number }): void {
  if (!DIAG_ON) return;
  counters.nMsg += 1;
  if (typeof e.timeStamp === 'number' && e.timeStamp > 0) {
    const q = Math.max(0, performance.now() - e.timeStamp);
    counters.qSum += q;
    if (q > counters.qMax) counters.qMax = q;
  }
  msgT0 = diagBegin();
}
export function diagMsgEnd(): void {
  if (!DIAG_ON || msgT0 === 0) return;
  diagEnd('msg', msgT0);
  msgT0 = 0;
}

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
    transport: `lt=${w.longTasks}/${Math.round(w.longTaskMs)}ms spr=${w.sprites} msg=${w.msgs} kb=${w.kb}`,
  };
}

export interface PhaseWindow {
  msg: number; rnd: number; spr: number; img: number;
  longTaskMs: number; rn: number; sn: number; mn: number; qAvg: number; qMax: number;
}

const r0 = (v: number) => String(Math.round(v));

/** Phase self times in ms; other is the long-task total no phase claims (style, layout, paint, raster, clone). */
export function formatPhases(w: PhaseWindow): { surface: string; transport: string } {
  const sum = w.msg + w.rnd + w.spr + w.img;
  const other = Math.max(0, w.longTaskMs - sum);
  return {
    surface: `ph msg=${r0(w.msg)} rnd=${r0(w.rnd)} spr=${r0(w.spr)} img=${r0(w.img)} other=${r0(other)}`,
    transport: `lt=${r0(w.longTaskMs)} sum=${r0(sum)} rn=${w.rn} sn=${w.sn} mn=${w.mn} q=${r0(w.qAvg)}/${r0(w.qMax)}`,
  };
}

export interface ImageWindow {
  created: number; hit: number; chg: number; timeouts: number; decN: number; decMs: number; decFail: number;
  entries: number; heldMpx: number;
}

export function formatImages(w: ImageWindow): { surface: string; transport: string } {
  return {
    surface: `im new=${w.created} dec=${w.decN}/${r0(w.decMs)}ms fail=${w.decFail} hit=${w.hit} chg=${w.chg}`,
    transport: `im tmo=${w.timeouts} held=${w.entries} heldpx=${w.heldMpx.toFixed(1)}M`,
  };
}

export interface DomShape {
  nodes: number; sampled: number; flt: number; xf: number; wc: number; shd: number; op: number; bf: number;
  sprites: number; big: number; layerMpx: number; urls: number; urlKb: number; natMpx: number;
}

export function formatDom(d: DomShape): { surface: string; transport: string } {
  return {
    surface: `dom n=${d.nodes} smp=${d.sampled} flt=${d.flt} xf=${d.xf} wc=${d.wc} shd=${d.shd} op=${d.op} bf=${d.bf}`,
    transport: `dom spr=${d.sprites} big=${d.big} lay=${d.layerMpx.toFixed(1)}M urls=${d.urls} kb=${d.urlKb} nat=${d.natMpx.toFixed(1)}M`,
  };
}

export function formatMem(m: { heapMb: number; limitMb: number; canvases: number; canvasMpx: number; imgs: number; blobCells: number }): { surface: string; transport: string } {
  return {
    surface: `mem heap=${m.heapMb}/${m.limitMb}MB cv=${m.canvases}/${m.canvasMpx.toFixed(1)}M img=${m.imgs}`,
    transport: `mem mode=${spriteMode} cells=${m.blobCells}`,
  };
}

export function sampleMem(): { heapMb: number; limitMb: number; canvases: number; canvasMpx: number; imgs: number; blobCells: number } {
  const pm = (performance as Performance & { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
  let px = 0;
  const cvs = document.body.querySelectorAll('div[style*="will-change"] canvas');
  cvs.forEach((c) => { px += (c as HTMLCanvasElement).width * (c as HTMLCanvasElement).height; });
  return {
    heapMb: pm ? Math.round(pm.usedJSHeapSize / 1048576) : -1,
    limitMb: pm ? Math.round(pm.jsHeapSizeLimit / 1048576) : -1,
    canvases: cvs.length,
    canvasMpx: px / 1e6,
    imgs: document.body.querySelectorAll('div[style*="will-change"] img').length,
    blobCells: cellCount(),
  };
}

/** Counts effect-bearing elements by computed style on a capped sample, plus the sprite layers in full. */
export function sampleDom(cap = 120): DomShape {
  const all = document.body.getElementsByTagName('*');
  const stride = Math.max(1, Math.ceil(all.length / cap));
  const d: DomShape = {
    nodes: all.length, sampled: 0, flt: 0, xf: 0, wc: 0, shd: 0, op: 0, bf: 0,
    sprites: 0, big: 0, layerMpx: 0, urls: 0, urlKb: 0, natMpx: 0,
  };
  for (let i = 0; i < all.length; i += stride) {
    const cs = getComputedStyle(all[i]);
    d.sampled += 1;
    if (cs.filter && cs.filter !== 'none') d.flt += 1;
    if (cs.transform && cs.transform !== 'none') d.xf += 1;
    if (cs.willChange && cs.willChange !== 'auto') d.wc += 1;
    if (cs.boxShadow && cs.boxShadow !== 'none') d.shd += 1;
    if (cs.opacity && parseFloat(cs.opacity) < 1) d.op += 1;
    const bf = (cs as CSSStyleDeclaration & { backdropFilter?: string }).backdropFilter;
    if (bf && bf !== 'none') d.bf += 1;
  }
  const dpr = window.devicePixelRatio || 1;
  const vp = window.innerWidth * window.innerHeight;
  const seen = new Set<string>();
  document.body.querySelectorAll<HTMLElement>('div[style*="will-change"]').forEach((el) => {
    d.sprites += 1;
    const r = el.getBoundingClientRect();
    d.layerMpx += (r.width * r.height * dpr * dpr) / 1e6;
    if (r.width * r.height > vp / 4) d.big += 1;
    const m = /url\("?([^")]*)"?\)/.exec(el.style.backgroundImage);
    if (m && !seen.has(m[1])) {
      seen.add(m[1]);
      d.urlKb += m[1].length / 1024;
      const img = heldImage(m[1]);
      if (img) d.natMpx += (img.naturalWidth * img.naturalHeight) / 1e6;
    }
  });
  d.urls = seen.size;
  d.urlKb = Math.round(d.urlKb);
  return d;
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
      deltas, longTasks, longTaskMs, sprites, msgs, kb: Math.round(bytes / 1024),
    });
    const c = counters;
    const ph = formatPhases({
      ...acc, longTaskMs, rn: c.nRnd, sn: c.nSpr, mn: c.nMsg,
      qAvg: c.nMsg ? c.qSum / c.nMsg : 0, qMax: c.qMax,
    });
    const ds = decodedStats();
    const im = formatImages({
      created: c.imgNew, hit: c.imgHit, chg: c.imgChg, timeouts: c.imgTimeout,
      decN: c.decN, decMs: c.decMs, decFail: c.decFail, entries: ds.entries, heldMpx: ds.bytes / 4 / 1e6,
    });
    let dom = { surface: 'dom ?', transport: '?' };
    try { dom = formatDom(sampleDom()); } catch { /* DOM unavailable */ }
    let mem = { surface: 'mem ?', transport: '?' };
    try { mem = formatMem(sampleMem()); } catch { /* DOM unavailable */ }
    const extra = [ph, im, dom, mem];
    extra.push({ surface: `cfg mode=${spriteMode} ${[...toggles].join(',')}`.slice(0, 64), transport: 'cfg' });
    for (const k of Object.keys(acc) as Phase[]) acc[k] = 0;
    for (const k of Object.keys(c) as (keyof typeof c)[]) c[k] = 0;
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
    for (const e of extra) {
      void postService('/diagnostics/client-mem', {
        source: 'renderer', surface: e.surface, transport: e.transport,
        ageMin: Math.round((performance.now() - startedAt) / 60_000),
        viewportW: window.innerWidth, viewportH: window.innerHeight, dpr: window.devicePixelRatio,
      });
    }
  }, SAMPLE_MS);
}
