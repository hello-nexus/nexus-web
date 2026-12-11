import { parsePoseFrame, POSE_SSE_URL, POSE_WS_URL, type PoseFrame } from './phonePose';

// How the pose frames reach the page. The WebSocket is the primary: the service's CSP allows ws: from its pages.
// Server-Sent Events are the fallback, used only where the page has no CSP (an HTTP connection to the relay would be
// refused under one, and trying it would only fill the console with violations).

const RECONNECT_MS = 1500;

export interface PoseTransportDeps {
  createSocket?: (url: string) => WebSocket;
  createEventSource?: (url: string) => EventSource;
  /** Whether the page is served with a CSP; the SSE fallback is allowed only when it is not. */
  pageHasCsp?: () => Promise<boolean>;
}

/** Reads the page's own response headers; a page whose headers cannot be read is assumed to have a CSP. */
export async function pageHasCsp(): Promise<boolean> {
  try {
    // The shell at the origin's root carries the service's CSP header; a HEAD of the panel route is refused.
    const res = await fetch(`${window.location.origin}/`, { cache: 'no-store' });
    return res.headers.has('content-security-policy');
  } catch {
    return true;
  }
}

export interface PoseConnection {
  stop: () => void;
  /** Sends a text message up the WebSocket when it is open; false otherwise. The relay logs what the page reports about itself. */
  send: (text: string) => boolean;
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
    ws.onopen = () => { opened = true; everOpened = true; };
    ws.onmessage = (e: MessageEvent) => handle(e.data);
    ws.onclose = () => {
      if (stopped || socket !== ws) return;
      socket = null;
      if (!opened && !everOpened) {
        // Never got through: the relay may only offer SSE. That is usable from a page without a CSP.
        void hasCsp().then(csp => {
          if (stopped) return;
          if (!csp) useSse();
          else timer = setTimeout(connect, RECONNECT_MS);
        });
        return;
      }
      timer = setTimeout(connect, RECONNECT_MS);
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
    send: text => {
      if (!socket || socket.readyState !== 1) return false;
      socket.send(text);
      return true;
    },
  };
}
