// Push topics for SDK apps: a topic is a dispatch read action Nexus already announces on the multiplex socket, so grant and payload are the action's own.
import type { MultiplexContextValue } from '../hooks/useMultiplexSocket';
import { getRenderCapture } from './renderCapture';

interface TopicSpec {
  /** Multiplex topics that announce a change; a frame's payload is ignored. */
  ws: readonly string[];
  /** Refresh period while no socket is available. */
  noSocketMs: number;
  /** Subscribing to the socket topic makes the service measure something, so a widget render capture polls the stand-in instead of subscribing. */
  meters?: boolean;
}

// displays.list does live DDC reads on macOS, so it never refreshes faster than the safety period.
export const APP_TOPICS: Readonly<Record<string, TopicSpec>> = {
  'media.nowPlaying': { ws: ['media'], noSocketMs: 5_000 },
  'displays.list': { ws: ['displays'], noSocketMs: 30_000 },
  'lighting.state': { ws: ['lighting'], noSocketMs: 5_000 },
  // cooling-realtime is the curve tick's fan-channel stream, sent only while it has a subscriber; it carries the live RPM and duty that cooling.state returns.
  'cooling.state': { ws: ['cooling', 'cooling-realtime'], noSocketMs: 5_000 },
  'audio.volume': { ws: ['volume'], noSocketMs: 5_000 },
  // audio/sessions pings on strip, level and mute changes only; audio/mixer would keep the meter sampling on while a tile is mounted.
  'audio.mixer': { ws: ['audio/sessions'], noSocketMs: 5_000 },
  // A switch (or any prefs change) announces on prefs; the result is the profile list and the active id.
  'profiles.list': { ws: ['prefs'], noSocketMs: 10_000 },
  'focus.state': { ws: ['focus'], noSocketMs: 10_000 },
  // The fps topic is the one that holds the Windows frame trace on: the service traces while it has a subscriber, so this is the only topic that makes the service measure.
  'fps.current': { ws: ['fps'], noSocketMs: 5_000, meters: true },
  'homeAssistant.entities': { ws: ['homeAssistant'], noSocketMs: 15_000 },
};

export const TOPIC_MIN_INTERVAL_MS = 500;
export const SAFETY_REFRESH_MS = 30_000;
export const MAX_TOPIC_SUBSCRIPTIONS = 8;

export type TopicMessage = { ok: true; result: unknown } | { ok: false; error: string };
export type TopicSubscribeResult = { ok: true; id: number } | { ok: false; error: string };

type Mux = Pick<MultiplexContextValue, 'subscribe' | 'unsubscribe'>;

export interface AppTopicsOptions {
  appId: string;
  getAllowed: () => readonly string[];
  dispatch: (action: string) => Promise<unknown>;
  getMux: () => Mux | null | undefined;
}

export interface AppTopics {
  subscribe(topic: string, onMessage: (message: TopicMessage) => void): TopicSubscribeResult;
  unsubscribe(id: number): void;
  /** Attaches subscriptions that started without a socket; call when the socket appears. */
  attachMux(): void;
  dispose(): void;
}

type Listener = (message: TopicMessage) => void;

interface Shared {
  listeners: Set<Listener>;
  getMux: () => Mux | null | undefined;
  dispatch: (action: string) => Promise<unknown>;
  last: TopicMessage | undefined;
  attachMux(): void;
  stop(): void;
}

// One refetch per (app, topic) per page, fanned out to every tile and surface of that app.
const shared = new Map<string, Shared>();

export function _resetAppTopicsForTests(): void {
  for (const s of [...shared.values()]) s.stop();
  shared.clear();
}

function createShared(key: string, topic: string, spec: TopicSpec, dispatch: (a: string) => Promise<unknown>, getMux: () => Mux | null | undefined): Shared {
  let stopped = false;
  let inflight = false;
  let dirty = false;
  let lastRunAt = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let refresh: ReturnType<typeof setInterval> | undefined;
  let mux: Mux | null = null;
  let lastJson: string | undefined;
  const entry: Shared = { listeners: new Set(), getMux, dispatch, last: undefined, attachMux: () => {}, stop: () => {} };
  const unavailable: TopicMessage = { ok: false, error: `topic '${topic}' unavailable` };

  const fanOut = (message: TopicMessage) => {
    entry.last = message;
    for (const l of [...entry.listeners]) {
      try { void Promise.resolve(l(message)).catch(() => { /* worker gone */ }); } catch { /* worker gone */ }
    }
  };

  const run = async () => {
    timer = undefined;
    if (stopped) return;
    inflight = true;
    lastRunAt = Date.now();
    let message: TopicMessage;
    try {
      const res = (await entry.dispatch(topic)) as { ok?: boolean; result?: unknown } | null;
      message = res && res.ok !== false ? { ok: true, result: res.result ?? null } : unavailable;
    } catch {
      message = unavailable;
    }
    inflight = false;
    if (stopped) return;
    if (message.ok) {
      const json = JSON.stringify(message.result);
      if (json !== lastJson || entry.last?.ok === false) { lastJson = json; fanOut(message); }
    } else if (entry.last?.ok !== false) {
      lastJson = undefined;
      fanOut(message);
    }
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

  const schedule = () => {
    if (refresh !== undefined) clearInterval(refresh);
    refresh = setInterval(request, mux ? SAFETY_REFRESH_MS : spec.noSocketMs);
  };
  const onFrame = () => request();

  entry.attachMux = () => {
    if (stopped || mux) return;
    if (spec.meters && getRenderCapture() !== null) return;
    const m = entry.getMux();
    if (!m) return;
    mux = m;
    for (const topicName of spec.ws) m.subscribe(topicName, onFrame);
    schedule();
    request();
  };
  entry.stop = () => {
    stopped = true;
    if (timer !== undefined) clearTimeout(timer);
    if (refresh !== undefined) clearInterval(refresh);
    if (mux) for (const topicName of spec.ws) mux.unsubscribe(topicName, onFrame);
    shared.delete(key);
  };

  entry.attachMux();
  if (!mux) { schedule(); request(); }
  return entry;
}

export function createAppTopics({ appId, getAllowed, dispatch, getMux }: AppTopicsOptions): AppTopics {
  const subs = new Map<number, { key: string; listener: Listener }>();
  let nextId = 1;

  const unsubscribe = (id: number) => {
    const sub = subs.get(id);
    if (!sub) return;
    subs.delete(id);
    const entry = shared.get(sub.key);
    if (!entry) return;
    entry.listeners.delete(sub.listener);
    if (entry.listeners.size === 0) entry.stop();
  };

  return {
    subscribe(topic, onMessage) {
      const spec = Object.prototype.hasOwnProperty.call(APP_TOPICS, topic) ? APP_TOPICS[topic] : undefined;
      if (!spec) return { ok: false, error: `unknown topic '${topic}'` };
      if (!getAllowed().includes(topic)) return { ok: false, error: `topic '${topic}' not in manifest dispatch allowlist` };
      if (subs.size >= MAX_TOPIC_SUBSCRIPTIONS) return { ok: false, error: 'too many topic subscriptions' };
      const key = `${appId}\u0000${topic}`;
      let entry = shared.get(key);
      const fresh = !entry;
      if (!entry) { entry = createShared(key, topic, spec, dispatch, getMux); shared.set(key, entry); }
      entry.listeners.add(onMessage);
      const id = nextId++;
      subs.set(id, { key, listener: onMessage });
      const last = entry.last;
      if (!fresh && last) {
        try { void Promise.resolve(onMessage(last)).catch(() => { /* worker gone */ }); } catch { /* worker gone */ }
      }
      return { ok: true, id };
    },
    unsubscribe,
    attachMux() {
      for (const { key } of subs.values()) shared.get(key)?.attachMux();
    },
    dispose() { for (const id of [...subs.keys()]) unsubscribe(id); },
  };
}
