// Connects the sealed session's cb frames to the replay: decodes, orders,
// applies, and asks the customer for a fresh snapshot whenever the stream
// cannot be trusted (start, sequence gap, apply failure, session resume).

import { CB_MAX_PAYLOAD_BYTES, CbReceiver, CbSender, type CbInput, type CbMessage } from '../shared/cobrowseCodec';
import type { CobrowseTransport } from '../shared/cobrowseTransport';
import { FileAssembler, isAcceptedFile, type CompletedFile } from './fileAssembler';
import type { Size } from './geometry';
import { ReplayHost } from './replayHost';
import { Sequencer } from './sequencer';

const RESYNC_RETRY_MS = 2000;
/** Largest customer message the rep reassembles; a DOM snapshot is the biggest thing that travels. */
const MAX_INBOUND_BYTES = CB_MAX_PAYLOAD_BYTES;
/** A customer file is accepted only this soon after the rep's own click. */
const FILE_AFTER_CLICK_MS = 10_000;

export interface ViewerControllerHooks {
  onViewport(size: Size): void;
  /** True while no usable snapshot has been applied. */
  onWaiting(waiting: boolean): void;
  onFile(file: CompletedFile): void;
  /** The rep's click produced a file of a type the viewer does not take. */
  onFileRefused(): void;
  /** True while the live leg is down and the session is resuming. */
  onReconnecting(reconnecting: boolean): void;
  /** The customer cannot produce a snapshot; no retry is sent until the session resumes. */
  onTooLarge?(tooLarge: boolean): void;
}

export class ViewerController {
  readonly host: ReplayHost;
  private readonly receiver = new CbReceiver({ maxOpen: 2, maxPayloadBytes: MAX_INBOUND_BYTES });
  private readonly sender = new CbSender();
  private readonly seq = new Sequencer();
  private readonly files = new FileAssembler();
  private readonly offFrame: () => void;
  private readonly offResume: () => void;
  private readonly offSuspend: () => void;
  private suspended = false;
  private tooLarge = false;
  private lastClickAt = -Infinity;
  private readonly retryTimer: ReturnType<typeof setInterval>;
  private disposed = false;

  private readonly transport: CobrowseTransport;
  private readonly hooks: ViewerControllerHooks;

  constructor(transport: CobrowseTransport, root: HTMLElement, hooks: ViewerControllerHooks) {
    this.transport = transport;
    this.hooks = hooks;
    this.host = new ReplayHost(root, { onResize: (size) => hooks.onViewport(size) });
    this.offFrame = transport.onFrame((bytes) => this.onFrame(bytes));
    this.offSuspend = transport.onSuspend(() => {
      this.suspended = true;
      this.hooks.onReconnecting(true);
    });
    this.offResume = transport.onResume(() => {
      this.suspended = false;
      this.hooks.onReconnecting(false);
      this.tooLarge = false;
      this.hooks.onTooLarge?.(false);
      this.files.reset();
      this.receiver.reset();
      this.invalidate();
    });
    this.retryTimer = setInterval(() => {
      this.files.sweep();
      if (this.seq.awaitingSnapshot && !this.suspended && !this.tooLarge) this.requestSnapshot();
    }, RESYNC_RETRY_MS);
    this.hooks.onWaiting(true);
    this.requestSnapshot();
  }

  private invalidate(): void {
    this.seq.invalidate();
    this.hooks.onWaiting(true);
    this.requestSnapshot();
  }

  private requestSnapshot(): void {
    this.send({ type: 'resync', lastSeq: this.seq.lastSeq });
  }

  send(msg: CbMessage): void {
    if (this.disposed || this.suspended) return;
    for (const frame of this.sender.encode(msg)) {
      void this.transport.sendFrame(frame).catch(() => {
        // The session reports its own failures; a dropped input frame is not worth surfacing.
      });
    }
  }

  sendInput(input: CbInput): void {
    if (input.kind === 'click' && !this.suspended) this.lastClickAt = Date.now();
    this.send({ type: 'input', input });
  }

  private onFrame(bytes: Uint8Array): void {
    if (this.disposed) return;
    let msg: CbMessage | null;
    try {
      msg = this.receiver.push(bytes);
    } catch {
      // A malformed frame cannot be placed in the stream, so the next snapshot has to repair it.
      if (!this.seq.awaitingSnapshot) this.invalidate();
      return;
    }
    if (!msg) return;
    try {
      this.handle(msg);
    } catch {
      this.invalidate();
    }
  }

  private handle(msg: CbMessage): void {
    switch (msg.type) {
      case 'snap':
        this.seq.onSnap(msg.seq);
        this.host.applySnap(msg.events, { w: msg.viewport.w, h: msg.viewport.h });
        this.hooks.onViewport({ w: msg.viewport.w, h: msg.viewport.h });
        this.hooks.onWaiting(false);
        break;
      case 'mut': {
        const verdict = this.seq.onMut(msg.seq);
        if (verdict === 'apply') this.host.applyMut(msg.events);
        else if (verdict === 'gap') this.invalidate();
        break;
      }
      case 'asset':
        this.host.assetArrived(msg);
        break;
      case 'canvas':
        this.host.setCanvasFrame(msg.nodeId, msg.seq, 'image/webp', msg.bytes);
        break;
      case 'file': {
        // A file is the answer to something the rep just clicked; anything else is dropped.
        if (!this.files.isOpen(msg.id)) {
          if (Date.now() - this.lastClickAt > FILE_AFTER_CLICK_MS) break;
          this.lastClickAt = -Infinity;
          if (!isAcceptedFile(msg.name)) {
            this.hooks.onFileRefused();
            break;
          }
        }
        const done = this.files.push(msg);
        if (done) this.hooks.onFile(done);
        break;
      }
      case 'error':
        this.tooLarge = true;
        this.hooks.onTooLarge?.(true);
        break;
      default:
        // input, cursor, ping and resync flow rep to customer only.
        break;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    clearInterval(this.retryTimer);
    this.offFrame();
    this.offResume();
    this.offSuspend();
    this.host.destroy();
  }
}
