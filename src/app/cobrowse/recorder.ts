// Records this page with rrweb and turns the events into `snap` and `mut` messages.
// Canvas recording stays off; the canvas sampler covers canvases.

import type { CbMessage } from '../../assist/shared/cobrowseCodec';
import type { AssetPipeline } from './assets';

/** Elements that carry secrets or show content from outside Nexus are blocked: the rep gets an empty box. */
export const MASK_SELECTOR = '[data-assist-mask]';

const FLUSH_MS = 60;
const EVENT_META = 4;
const EVENT_FULL_SNAPSHOT = 2;

export const RECORD_OPTIONS = {
  blockSelector: MASK_SELECTOR,
  maskInputOptions: { password: true },
  inlineStylesheet: true,
  recordCanvas: false,
  collectFonts: false,
  inlineImages: false,
  recordCrossOriginIframes: false,
  slimDOMOptions: 'all',
  sampling: { mousemove: false, mouseInteraction: false, scroll: 100, input: 'all' },
  errorHandler: () => true,
} as const;

interface RrwebEvent {
  type: number;
  timestamp: number;
  data?: unknown;
}

export interface Recorder {
  /** Drops pending updates and sends a fresh full snapshot. */
  resync(): void;
  /** The recorder's id for a node, or a negative number when it is not in the mirror. */
  mirrorId(node: Node): number;
  stop(): void;
}

export interface RecorderDeps {
  send: (msg: CbMessage) => void;
  pipeline: AssetPipeline;
}

function viewport() {
  return { w: Math.max(1, window.innerWidth), h: Math.max(1, window.innerHeight), dpr: window.devicePixelRatio || 1 };
}

export async function startRecorder(deps: RecorderDeps): Promise<Recorder> {
  const { record } = await import('rrweb');
  let seq = 0;
  let stopped = false;
  let awaitingSnapshot = true;
  let group: RrwebEvent[] = [];
  let pendingSnapshot: RrwebEvent[] | null = null;
  let buffer: RrwebEvent[] = [];
  let chain: Promise<void> = Promise.resolve();

  const dispatch = (kind: 'snap' | 'mut', events: RrwebEvent[]) => {
    chain = chain.then(async () => {
      if (stopped) return;
      const clean = await deps.pipeline.prepare(events);
      const next = seq++;
      deps.send(kind === 'snap'
        ? { type: 'snap', seq: next, viewport: viewport(), events: clean }
        : { type: 'mut', seq: next, events: clean });
    }).catch(() => undefined);
  };

  const flush = () => {
    if (pendingSnapshot) {
      const snapshot = pendingSnapshot;
      pendingSnapshot = null;
      if (!snapshot.some((e) => e.type === EVENT_META)) {
        snapshot.unshift({ type: EVENT_META, timestamp: Date.now(), data: { href: location.href, width: window.innerWidth, height: window.innerHeight } });
      }
      dispatch('snap', snapshot);
    }
    if (buffer.length > 0 && !awaitingSnapshot) {
      const events = buffer;
      buffer = [];
      dispatch('mut', events);
    }
  };

  const stopRecording = record({
    ...RECORD_OPTIONS,
    emit(event) {
      if (stopped) return;
      const e = event as unknown as RrwebEvent;
      if (awaitingSnapshot) {
        // A snapshot in progress supersedes every incremental event before it.
        if (e.type === EVENT_META) group = [e];
        else if (e.type === EVENT_FULL_SNAPSHOT) {
          pendingSnapshot = [...group, e];
          group = [];
          awaitingSnapshot = false;
        }
        return;
      }
      buffer.push(e);
    },
  });
  const timer = window.setInterval(flush, FLUSH_MS);
  flush();

  return {
    resync() {
      if (stopped) return;
      buffer = [];
      group = [];
      pendingSnapshot = null;
      awaitingSnapshot = true;
      record.takeFullSnapshot(true);
      flush();
    },
    mirrorId(node) {
      return record.mirror.getId(node);
    },
    stop() {
      if (stopped) return;
      flush();
      stopped = true;
      window.clearInterval(timer);
      stopRecording?.();
    },
  };
}
