// Opaque-origin sandboxed worker bridge.
//
// Hosts an untrusted SDK widget or Canvas renderer worker inside a hidden
// `<iframe sandbox="allow-scripts" src="/sandbox.html">` (no `allow-same-origin`).
// Because the iframe has an opaque origin (`null`) and a `default-src 'none'`
// CSP, the module worker it spawns inherits zero ambient authority on the
// dashboard origin: it cannot `import()` or `fetch()` same-origin endpoints
// like `/pair` or `/panel/phone/pair-qr`, and has no access to cookies or
// storage. Host <-> worker messages ride a transferred `MessagePort` directly,
// preserving `MessagePort` (@quilted/threads UI), `OffscreenCanvas`, and
// `ArrayBuffer` transfers.


export const SANDBOX_IFRAME_PATH = '/sandbox.html';

export interface SandboxErrorEvent {
  message: string;
  filename?: string;
  lineno?: number;
  /** The shown frame was reloaded by a DOM move, which ends its worker. */
  reloaded?: boolean;
}

export interface SandboxWorker {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  /** Sends `message` with `canvas` set to the frame's own OffscreenCanvas; only once, only with `canvasHost`. */
  postWithFrameCanvas(message: object): void;
  addEventListener(type: 'message', listener: (ev: MessageEvent) => void): void;
  addEventListener(type: 'error', listener: (ev: SandboxErrorEvent) => void): void;
  terminate(): void;
}

export interface CreateSandboxWorkerOptions {
  name: string;
  bootPrefix: string;
  modules: Array<Blob | string> | Promise<Array<Blob | string>>;
  errorMsgType: string;
  /** Shows the frame filling this element, with a canvas of its own for the worker. */
  canvasHost?: HTMLElement;
}

// Registry mapping host-created blob URLs (from useSdkBundle) back to their
// underlying Blobs so createSandboxWorker can hand bytes into the opaque iframe
// without a redundant fetch().
const blobUrlRegistry = new Map<string, Blob>();

export function registerBlobUrl(url: string, blob: Blob): void {
  blobUrlRegistry.set(url, blob);
}

export function getRegisteredBlob(url: string): Blob | undefined {
  return blobUrlRegistry.get(url);
}

export async function resolveModuleBlob(url: string): Promise<Blob> {
  const cached = blobUrlRegistry.get(url);
  if (cached) return cached;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load module (${res.status})`);
  return await res.blob();
}

export function createSandboxWorker(opts: CreateSandboxWorkerOptions): SandboxWorker {
  const messageListeners: Array<(ev: MessageEvent) => void> = [];
  const errorListeners: Array<(ev: SandboxErrorEvent) => void> = [];
  const channel = new MessageChannel();

  const emitError = (err: SandboxErrorEvent) => {
    for (const cb of [...errorListeners]) cb(err);
  };

  channel.port1.addEventListener('message', (ev: MessageEvent) => {
    const d = ev.data as { __nexusSandboxError?: SandboxErrorEvent; __nexusSandboxMsg?: unknown } | null;
    if (!d || typeof d !== 'object') return;
    if ('__nexusSandboxError' in d && d.__nexusSandboxError) {
      emitError(d.__nexusSandboxError);
      return;
    }
    if ('__nexusSandboxMsg' in d) {
      const unwrapped = { data: d.__nexusSandboxMsg, ports: ev.ports } as unknown as MessageEvent;
      for (const cb of [...messageListeners]) cb(unwrapped);
    }
  });
  channel.port1.start();

  const iframe = document.createElement('iframe');
  iframe.setAttribute('sandbox', 'allow-scripts');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.tabIndex = -1;
  // A color-scheme differing from the frame document's paints an opaque backdrop under the canvas.
  iframe.style.cssText = opts.canvasHost
    ? 'display:block;width:100%;height:100%;border:0;pointer-events:none;color-scheme:normal'
    : 'display:none;width:0;height:0;border:0;position:absolute';
  iframe.src = SANDBOX_IFRAME_PATH;

  let terminated = false;
  let booted = false;
  let loads = 0;

  const iframeLoaded = new Promise<void>((resolve, reject) => {
    iframe.addEventListener('load', () => {
      loads++;
      if (loads === 1) resolve();
      // A shown frame moves with the page; reinserting it reloads it, which ends the worker.
      else if (opts.canvasHost && !terminated) emitError({ message: 'sandbox frame reloaded', reloaded: true });
    });
    iframe.addEventListener('error', () => reject(new Error('sandbox frame failed to load')), { once: true });
  });

  (opts.canvasHost ?? document.body ?? document.documentElement).appendChild(iframe);

  void Promise.all([iframeLoaded, Promise.resolve(opts.modules)])
    .then(([, modules]) => {
      if (terminated) return;
      const win = iframe.contentWindow;
      if (!win) {
        emitError({ message: 'sandbox frame has no contentWindow' });
        return;
      }
      booted = true;
      win.postMessage(
        {
          type: 'nexus.sandbox.boot',
          name: opts.name,
          bootPrefix: opts.bootPrefix,
          modules,
          errorMsgType: opts.errorMsgType,
          canvas: opts.canvasHost !== undefined,
        },
        '*',
        [channel.port2],
      );
    })
    .catch((err: unknown) => {
      if (!terminated) emitError({ message: String(err instanceof Error ? err.message : err) });
    });

  return {
    postMessage(message: unknown, transfer?: Transferable[]) {
      if (terminated) return;
      channel.port1.postMessage(message, transfer ?? []);
    },
    postWithFrameCanvas(message: object) {
      if (terminated) return;
      channel.port1.postMessage({ __nexusSandboxCmd: 'canvas', message });
    },
    addEventListener(type: 'message' | 'error', listener: ((ev: MessageEvent) => void) | ((ev: SandboxErrorEvent) => void)) {
      if (type === 'message') messageListeners.push(listener as (ev: MessageEvent) => void);
      else if (type === 'error') errorListeners.push(listener as (ev: SandboxErrorEvent) => void);
    },
    terminate() {
      if (terminated) return;
      terminated = true;
      if (booted) {
        try { channel.port1.postMessage({ __nexusSandboxCmd: 'terminate' }); } catch { /* ignore */ }
      } else {
        try { channel.port2.close(); } catch { /* ignore */ }
      }
      try { channel.port1.close(); } catch { /* ignore */ }
      try { iframe.remove(); } catch { /* ignore */ }
      messageListeners.length = 0;
      errorListeners.length = 0;
    },
  };
}
