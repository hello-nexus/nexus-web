import { parsePoseFrame, POSE_SSE_URL, POSE_WS_URL, type PoseFrame } from './phonePose';

// How the pose frames reach the page. The WebSocket is the primary: the service's CSP allows ws: from its pages.
// Server-Sent Events are the fallback, used only where the page has no CSP (an HTTP connection to the relay would be
// refused under one, and trying it would only fill the console with violations).

const RECONNECT_MIN_MS = 1500;
const RECONNECT_MAX_MS = 30000;

export interface PoseTransportDeps {
  createSocket?: (url: string) => WebSocket;
  createEventSource?: (url: string) => EventSource;
  /** Whether the page is served with a CSP; the SSE fallback is allowed only when it is not. */
  pageHasCsp?: () => Promise<boolean>;
}

let cspAnswer: Promise<boolean> | null = null;

/** Reads the page's own response headers, once per page; a page whose headers cannot be read is assumed to have a CSP. */
export function pageHasCsp(): Promise<boolean> {
  cspAnswer ??= (async () => {
    try {
      // The shell at the origin's root carries the service's CSP header; a HEAD of the panel route is refused.
      const res = await fetch(`${window.location.origin}/`, { cache: 'no-store' });
      return res.headers.has('content-security-policy');
    } catch {
      // A failed read is not an answer: the next attempt asks again.
      cspAnswer = null;
      return true;
    }
  })();
  return cspAnswer;
}

export interface PoseConnection {
  stop: () => void;
}

/** Starts receiving poses; `stop` ends it. */
export function connectPoseStream(onPose: (frame: PoseFrame) => void, deps: PoseTransportDeps = {}): PoseConnection {
  const createSocket = deps.createSocket ?? (url => new WebSocket(url));
  const createEventSource = deps.createEventSource ?? (url => new EventSource(url));
  const hasCsp = deps.pageHasCsp ?? pageHasCsp;
  let stopped = false;
  let socket: WebSocket | null = null;
  let source: EventSource | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let everOpened = false;
  let retryMs = RECONNECT_MIN_MS;

  const retry = () => {
    timer = setTimeout(connect, retryMs);
    retryMs = Math.min(RECONNECT_MAX_MS, retryMs * 2);
  };

  const handle = (data: unknown) => {
    if (typeof data !== 'string') return;
    const frame = parsePoseFrame(data);
    if (frame) onPose(frame);
  };

  const useSse = () => {
    if (stopped || (typeof EventSource === 'undefined' && !deps.createEventSource)) return;
    source = createEventSource(POSE_SSE_URL);
    source.onmessage = (e: MessageEvent) => handle(e.data);
  };

  const connect = () => {
    if (stopped) return;
    let opened = false;
    const ws = createSocket(POSE_WS_URL);
    socket = ws;
    ws.onopen = () => { opened = true; everOpened = true; retryMs = RECONNECT_MIN_MS; };
    ws.onmessage = (e: MessageEvent) => handle(e.data);
    ws.onclose = () => {
      if (stopped || socket !== ws) return;
      socket = null;
      if (!opened && !everOpened) {
        // Never got through: the relay may only offer SSE. That is usable from a page without a CSP.
        void hasCsp().then(csp => {
          if (stopped) return;
          if (!csp) useSse();
          else retry();
        });
        return;
      }
      retry();
    };
  };
  connect();

  return {
    stop: () => {
      stopped = true;
      clearTimeout(timer);
      if (socket) { socket.onclose = null; socket.close(); }
      source?.close();
    },
  };
}
