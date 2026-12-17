// Wraps the rrweb Replayer for the rep's live view. The Replayer builds the
// customer's document in an iframe sandboxed to allow-same-origin only (no
// allow-scripts), so nothing the customer's page contains can run here.

import { Replayer } from 'rrweb';
import type { eventWithTime } from '@rrweb/types';
import 'rrweb/dist/style.css';
import type { Size } from './geometry';
import { AssetStore } from './assetStore';
import { BLANK_URL, rewriteEvent } from './replayRewrite';

const LIVE_BUFFER_MS = 100;
const SWEEP_MS = 250;
// How long a resolved placeholder keeps being swapped in, for nodes the replayer has not built yet.
const PLACEHOLDER_GRACE_MS = 5000;
const MAX_PLACEHOLDERS = 4096;
const HOVER_MIN_INTERVAL_MS = 40;

/** Elements the rep may not operate: shown greyed, never targeted by rep input. */
export const NO_REP_SELECTOR = '[data-assist-no-rep]';

const REPLAY_STYLE_RULES = [
  `${NO_REP_SELECTOR} { opacity: 0.45 !important; filter: grayscale(1) !important; cursor: not-allowed !important; }`,
];

type RrwebEvent = eventWithTime;

export interface ReplayHostOptions {
  onResize(size: Size): void;
}

export class ReplayHost {
  private replayer: Replayer | null = null;
  private readonly assets = new AssetStore();
  // Unresolved customer URL -> fixed-width placeholder written into the replayed document.
  private readonly placeholderByUrl = new Map<string, string>();
  private placeholderSeq = 0;
  private readonly resolved: Array<{ from: string; to: string; until: number }> = [];
  private lastStamp = 0;
  private lastHover = { at: 0, id: -1 };
  private readonly canvasFrames = new Map<number, { seq: number; blobUrl: string }>();
  private readonly appliedFrame = new WeakMap<object, string>();
  private readonly sweepTimer: ReturnType<typeof setInterval>;
  private size: Size | null = null;
  private scale = 1;

  private readonly root: HTMLElement;
  private readonly opts: ReplayHostOptions;

  constructor(root: HTMLElement, opts: ReplayHostOptions) {
    this.root = root;
    this.opts = opts;
    this.sweepTimer = setInterval(() => this.sweep(), SWEEP_MS);
  }

  get viewport(): Size | null {
    return this.size;
  }

  /** The element the rep's focus can land on when a replayed focus event fires. */
  get frameElement(): HTMLIFrameElement | null {
    return this.replayer?.iframe ?? null;
  }

  private ensureReplayer(): Replayer {
    if (this.replayer) return this.replayer;
    const replayer = new Replayer([], {
      root: this.root,
      liveMode: true,
      mouseTail: false,
      showWarning: false,
      insertStyleRules: REPLAY_STYLE_RULES,
    });
    replayer.on('resize', (dim) => {
      const d = dim as { width: number; height: number };
      this.setSize({ w: d.width, h: d.height });
    });
    replayer.startLive(Date.now() - LIVE_BUFFER_MS);
    this.replayer = replayer;
    this.applyScale();
    return replayer;
  }

  private setSize(size: Size): void {
    if (this.size && this.size.w === size.w && this.size.h === size.h) return;
    this.size = size;
    this.opts.onResize(size);
  }

  setScale(scale: number): void {
    this.scale = scale;
    this.applyScale();
  }

  private applyScale(): void {
    const wrapper = this.replayer?.wrapper;
    if (!wrapper) return;
    wrapper.style.transformOrigin = '0 0';
    wrapper.style.transform = `scale(${this.scale})`;
  }

  private resolveUrl = (url: string): string => {
    const hit = this.assets.resolve(url);
    if (hit) return hit;
    let placeholder = this.placeholderByUrl.get(url);
    if (!placeholder) {
      if (this.placeholderSeq >= MAX_PLACEHOLDERS) return BLANK_URL;
      placeholder = `data:,cb-pending-${String(this.placeholderSeq).padStart(5, '0')}`;
      this.placeholderSeq += 1;
      this.placeholderByUrl.set(url, placeholder);
    }
    return placeholder;
  };

  private feed(events: unknown[]): void {
    for (const raw of events) {
      const event = raw as RrwebEvent;
      rewriteEvent(event, { resolve: this.resolveUrl });
      this.lastStamp = Math.max(Date.now(), this.lastStamp + 1);
      const stamped = { ...event, timestamp: this.lastStamp } as RrwebEvent;
      if (!this.replayer && event.type !== 4) continue;
      this.ensureReplayer().addEvent(stamped);
    }
  }

  applySnap(events: unknown[], viewport: Size): void {
    this.setSize(viewport);
    this.feed(events);
  }

  applyMut(events: unknown[]): void {
    this.feed(events);
  }

  assetArrived(msg: { mime: string; url?: string; bytes: Uint8Array }): void {
    if (this.assets.add(msg)) this.sweep();
  }

  setCanvasFrame(nodeId: number, seq: number, mime: string, bytes: Uint8Array): void {
    if (!/^image\/(?:webp|png|jpeg)$/.test(mime)) return;
    const prev = this.canvasFrames.get(nodeId);
    if (prev && seq <= prev.seq) return;
    const blobUrl = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mime }));
    if (prev) URL.revokeObjectURL(prev.blobUrl);
    this.canvasFrames.set(nodeId, { seq, blobUrl });
    this.paintCanvas(nodeId);
  }

  private paintCanvas(nodeId: number): void {
    const frame = this.canvasFrames.get(nodeId);
    const el = this.replayer?.getMirror().getNode(nodeId) as HTMLElement | null | undefined;
    if (!frame || !el || el.nodeName !== 'CANVAS') return;
    if (this.appliedFrame.get(el) === frame.blobUrl) return;
    el.style.backgroundImage = `url("${frame.blobUrl}")`;
    el.style.backgroundSize = '100% 100%';
    el.style.backgroundRepeat = 'no-repeat';
    this.appliedFrame.set(el, frame.blobUrl);
  }

  /** Swaps late assets into the nodes that wait on a placeholder, and paints late canvas frames. */
  private sweep(): void {
    const replayer = this.replayer;
    if (!replayer) return;
    const now = Date.now();
    for (const [url, placeholder] of this.placeholderByUrl) {
      const blob = this.assets.resolve(url);
      if (!blob) continue;
      this.resolved.push({ from: placeholder, to: blob, until: now + PLACEHOLDER_GRACE_MS });
      this.placeholderByUrl.delete(url);
    }
    while (this.resolved.length > 0 && this.resolved[0].until < now) this.resolved.shift();
    if (this.resolved.length > 0) {
      const doc = replayer.iframe.contentDocument;
      if (doc) this.swapPlaceholders(doc);
    }
    for (const nodeId of this.canvasFrames.keys()) this.paintCanvas(nodeId);
  }

  private swapPlaceholders(doc: Document): void {
    const swap = (text: string): string => {
      let out = text;
      for (const { from, to } of this.resolved) if (out.includes(from)) out = out.split(from).join(to);
      return out;
    };
    for (const el of Array.from(doc.querySelectorAll('*'))) {
      if (el.localName === 'style') {
        const css = el.textContent ?? '';
        const next = swap(css);
        if (next !== css) el.textContent = next;
      }
      for (const attr of Array.from(el.attributes)) {
        const next = swap(attr.value);
        if (next !== attr.value) el.setAttribute(attr.name, next);
      }
      if (el.localName === 'iframe' && (el as HTMLIFrameElement).contentDocument) {
        this.swapPlaceholders((el as HTMLIFrameElement).contentDocument as Document);
      }
    }
  }

  private elementAt(x: number, y: number): Element | null {
    const doc = this.replayer?.iframe.contentDocument;
    return doc ? doc.elementFromPoint(x, y) : null;
  }

  /** True when the customer point is on, or inside, a control the rep may not operate. */
  isBlockedAt(x: number, y: number): boolean {
    return this.elementAt(x, y)?.closest(NO_REP_SELECTOR) != null;
  }

  /** Shows :hover under the rep's pointer by feeding the replayer a pointer move. */
  hoverAt(x: number, y: number): void {
    const replayer = this.replayer;
    const el = this.elementAt(x, y);
    if (!replayer || !el) return;
    const id = replayer.getMirror().getId(el);
    const now = performance.now();
    if (id < 0 || (id === this.lastHover.id && now - this.lastHover.at < 1000) || now - this.lastHover.at < HOVER_MIN_INTERVAL_MS) return;
    this.lastHover = { at: now, id };
    this.lastStamp = Math.max(Date.now(), this.lastStamp + 1);
    replayer.addEvent({
      type: 3,
      timestamp: this.lastStamp,
      data: { source: 1, positions: [{ x, y, id, timeOffset: 0 }] },
    } as unknown as RrwebEvent);
  }

  destroy(): void {
    clearInterval(this.sweepTimer);
    this.replayer?.destroy();
    this.replayer = null;
    this.assets.dispose();
    for (const frame of this.canvasFrames.values()) URL.revokeObjectURL(frame.blobUrl);
    this.canvasFrames.clear();
    this.placeholderByUrl.clear();
    this.resolved.length = 0;
  }
}
