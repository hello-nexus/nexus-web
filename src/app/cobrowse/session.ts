// Customer side of Remote Assist co-browsing. The dashboard starts one of these while a
// session is active. It holds a socket to the local service and does nothing else until
// the rep's page first speaks; only then does it record, replay and patch anything.

import { resolveAuthWs, resolveHttp } from '../../api/service';
import type { CbMessage } from '../../assist/shared/cobrowseCodec';
import { createAssetPipeline } from './assets';
import { startAttribution } from './attribution';
import { setCanvasDrawnListener } from '../../lib/canvasDrawnHook';
import { createCanvasSampler, grabCanvas, hookAnimationFrames } from './canvasSampler';
import { watchDownloads } from './downloads';
import { createRepOverlay } from './overlay';
import { startRecorder, type Recorder } from './recorder';
import { createReplayer } from './replay';
import { openCobrowseTransport, type CobrowseTransport, type SocketLike } from './transport';

const SAMPLER_TICK_MS = 100;
const COBROWSE_SOCKET_PATH = '/assist/cobrowse';
const PING_MIN_GAP_MS = 300;
const RESYNC_MIN_GAP_MS = 2000;

/** Lets one call through per gap; later calls inside the gap are dropped. */
export function createRateGate(gapMs: number, now: () => number = Date.now): () => boolean {
  let last = -Infinity;
  return () => {
    const t = now();
    if (t - last < gapMs) return false;
    last = t;
    return true;
  };
}

export interface CobrowseSessionDeps {
  /** Localized text for the 403 a rep gets when the page refuses its request. */
  refusalMessage?: () => string;
  openSocket?: () => Promise<SocketLike>;
}

async function openLocalSocket(): Promise<SocketLike> {
  return new WebSocket(await resolveAuthWs(COBROWSE_SOCKET_PATH)) as unknown as SocketLike;
}

function serviceOrigin(): string[] {
  try {
    return [new URL(resolveHttp('/')).origin];
  } catch {
    return [];
  }
}

/** Starts the session; the returned function ends it and undoes everything it installed. */
export function startCustomerCobrowse(deps: CobrowseSessionDeps = {}): () => void {
  let stopped = false;
  let transport: CobrowseTransport | null = null;
  let recorder: Recorder | null = null;
  let teardown: (() => void) | null = null;
  let onRep: ((msg: CbMessage) => void) | null = null;

  const send = (msg: CbMessage) => transport?.send(msg);

  const beginCapture = () => {
    if (teardown || stopped) return;
    const undoAttribution = startAttribution({ serviceOrigins: serviceOrigin(), refusalMessage: deps.refusalMessage });
    const replayer = createReplayer();
    const overlay = createRepOverlay();
    const undoDownloads = watchDownloads({ send, canSendBulk: () => transport?.canSendBulk() ?? false });
    const pipeline = createAssetPipeline(send);
    let pointer: { x: number; y: number } | null = null;
    const allowPing = createRateGate(PING_MIN_GAP_MS);
    const allowResync = createRateGate(RESYNC_MIN_GAP_MS);
    const sampler = createCanvasSampler({
      send,
      canSend: () => transport?.canSendBulk() ?? false,
      nodeIdOf: (canvas) => recorder?.mirrorId(canvas) ?? -1,
      grab: grabCanvas,
      pointer: () => pointer,
    });
    const undoFrames = hookAnimationFrames(() => sampler.tick());
    const undoDrawn = setCanvasDrawnListener((canvas) => sampler.drawn(canvas));
    const samplerTimer = window.setInterval(() => sampler.tick(), SAMPLER_TICK_MS);

    void startRecorder({ send, pipeline }).then((started) => {
      if (stopped) { started.stop(); return; }
      recorder = started;
    }, () => undefined);

    onRep = (msg) => {
      switch (msg.type) {
        case 'input': replayer.handle(msg.input); break;
        case 'cursor': pointer = { x: msg.x, y: msg.y }; overlay.moveCursor(msg.x, msg.y); break;
        case 'ping': if (allowPing()) overlay.ping(msg.x, msg.y); break;
        // Until the recorder is up, its first snapshot is the answer.
        case 'resync': if (allowResync()) recorder?.resync(); break;
        default: break;
      }
    };

    teardown = () => {
      window.clearInterval(samplerTimer);
      undoFrames();
      undoDrawn();
      sampler.destroy();
      recorder?.stop();
      recorder = null;
      pipeline.reset();
      undoDownloads();
      overlay.destroy();
      replayer.destroy();
      undoAttribution();
    };
  };

  transport = openCobrowseTransport({
    openSocket: deps.openSocket ?? openLocalSocket,
    onMessage: (msg) => {
      beginCapture();
      onRep?.(msg);
    },
    onEnded: () => { stop(); },
    onOverflow: () => { recorder?.resync(); },
  });

  function stop() {
    if (stopped) return;
    stopped = true;
    transport?.close();
    transport = null;
    teardown?.();
    teardown = null;
    onRep = null;
  }

  return stop;
}
