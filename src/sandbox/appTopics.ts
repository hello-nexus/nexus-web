/**
 * Push topics for SDK apps (the worker's useTopic). A topic is a dispatch read
 * action that Nexus already announces on the multiplex socket: the host listens
 * for that announcement and re-runs the SAME dispatch call, so the payload is
 * exactly the action's result and the grant is exactly the manifest's
 * capabilities.dispatch entry for it (the service still enforces it on every
 * call). The worker never gets a socket or a raw frame.
 */
import type { MultiplexContextValue } from '../hooks/useMultiplexSocket';

/** Topic name (equal to the dispatch read action it mirrors) to the multiplex topic that announces a change. */
export const APP_TOPICS: Readonly<Record<string, string>> = {
  'media.nowPlaying': 'media',
  'displays.list': 'displays',
};

/** Floor between two deliveries of one subscription. */
export const TOPIC_MIN_INTERVAL_MS = 500;
/** Refresh while the socket is open: covers a change announced during a reconnect gap. */
const SAFETY_REFRESH_MS = 30_000;
/** Refresh when there is no socket at all. */
const NO_SOCKET_REFRESH_MS = 5_000;
export const MAX_TOPIC_SUBSCRIPTIONS = 8;

export type TopicMessage = { ok: true; result: unknown } | { ok: false; error: string };
export type TopicSubscribeResult = { ok: true; id: number } | { ok: false; error: string };

export interface AppTopicsOptions {
  /** The manifest's capabilities.dispatch allowlist, read at subscribe time. */
  getAllowed: () => readonly string[];
  /** The app's gated dispatch; resolves the `{ ok, result }` envelope or null. */
  dispatch: (action: string) => Promise<unknown>;
  getMux: () => Pick<MultiplexContextValue, 'subscribe' | 'unsubscribe'> | null | undefined;
}

export interface AppTopics {
  subscribe(topic: string, onMessage: (message: TopicMessage) => void): TopicSubscribeResult;
  unsubscribe(id: number): void;
  dispose(): void;
}

interface Sub {
  stop: () => void;
}

export function createAppTopics({ getAllowed, dispatch, getMux }: AppTopicsOptions): AppTopics {
  const subs = new Map<number, Sub>();
  let nextId = 1;

  const subscribe: AppTopics['subscribe'] = (topic, onMessage) => {
    const wsTopic = Object.prototype.hasOwnProperty.call(APP_TOPICS, topic) ? APP_TOPICS[topic] : undefined;
    if (!wsTopic) return { ok: false, error: `unknown topic '${topic}'` };
    if (!getAllowed().includes(topic)) return { ok: false, error: `topic '${topic}' not in manifest dispatch allowlist` };
    if (subs.size >= MAX_TOPIC_SUBSCRIPTIONS) return { ok: false, error: 'too many topic subscriptions' };

    let stopped = false;
    let inflight = false;
    let dirty = false;
    let lastRunAt = -Infinity;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastWasError = false;

    const deliver = (message: TopicMessage) => {
      try { void Promise.resolve(onMessage(message)).catch(() => { /* worker gone */ }); } catch { /* worker gone */ }
    };

    const run = async () => {
      timer = undefined;
      if (stopped) return;
      inflight = true;
      lastRunAt = Date.now();
      let message: TopicMessage;
      try {
        const res = (await dispatch(topic)) as { ok?: boolean; result?: unknown } | null;
        message = res && res.ok !== false
          ? { ok: true, result: res.result ?? null }
          : { ok: false, error: `topic '${topic}' unavailable` };
      } catch {
        message = { ok: false, error: `topic '${topic}' unavailable` };
      }
      inflight = false;
      if (stopped) return;
      // A repeated failure is not news; the next success or the first failure is.
      if (message.ok || !lastWasError) deliver(message);
      lastWasError = !message.ok;
      if (dirty) { dirty = false; request(); }
    };

    const request = () => {
      if (stopped) return;
      if (inflight) { dirty = true; return; }
      if (timer !== undefined) return;
      const wait = TOPIC_MIN_INTERVAL_MS - (Date.now() - lastRunAt);
      if (wait <= 0) void run();
      else timer = setTimeout(() => { void run(); }, wait);
    };

    const mux = getMux();
    const listener = () => request();
    mux?.subscribe(wsTopic, listener);
    const refresh = setInterval(request, mux ? SAFETY_REFRESH_MS : NO_SOCKET_REFRESH_MS);
    request();

    const id = nextId++;
    subs.set(id, {
      stop: () => {
        stopped = true;
        if (timer !== undefined) clearTimeout(timer);
        clearInterval(refresh);
        mux?.unsubscribe(wsTopic, listener);
      },
    });
    return { ok: true, id };
  };

  const unsubscribe = (id: number) => {
    subs.get(id)?.stop();
    subs.delete(id);
  };

  return {
    subscribe,
    unsubscribe,
    dispose: () => { for (const id of [...subs.keys()]) unsubscribe(id); },
  };
}
