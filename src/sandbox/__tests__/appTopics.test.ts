import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setRenderCapture } from '../renderCapture';
import { APP_TOPICS, MAX_TOPIC_SUBSCRIPTIONS, TOPIC_MIN_INTERVAL_MS, _resetAppTopicsForTests, createAppTopics, type TopicMessage } from '../appTopics';

let calls = 0;
function setup(allowed: string[], dispatch = vi.fn().mockImplementation(async () => ({ ok: true, result: { n: ++calls } }))) {
  const listeners = new Map<string, Set<() => void>>();
  const mux = {
    subscribe: vi.fn((t: string, l: () => void) => { (listeners.get(t) ?? listeners.set(t, new Set()).get(t)!).add(l); }),
    unsubscribe: vi.fn((t: string, l: () => void) => { listeners.get(t)?.delete(l); }),
  };
  const topics = createAppTopics({ appId: 'com.test.a', getAllowed: () => allowed, dispatch, getMux: () => mux });
  const frame = (t: string) => { for (const l of [...(listeners.get(t) ?? [])]) l(); };
  return { topics, dispatch, mux, frame };
}

describe('createAppTopics', () => {
  beforeEach(() => { vi.useFakeTimers(); calls = 0; });
  afterEach(() => { _resetAppTopicsForTests(); vi.useRealTimers(); });

  it('the allowlist is explicit, and a bare fps socket topic is not on it', () => {
    expect(Object.keys(APP_TOPICS).sort()).toEqual(['audio.mixer', 'audio.volume', 'cooling.state', 'displays.list', 'focus.state', 'fps.current', 'homeAssistant.entities', 'lighting.state', 'media.nowPlaying', 'profiles.list']);
  });

  it.each([
    ['lighting.state', 'lighting'],
    ['cooling.state', 'cooling-realtime'],
    ['cooling.state', 'cooling'],
    ['audio.volume', 'volume'],
    ['audio.mixer', 'audio/sessions'],
    ['profiles.list', 'prefs'],
    ['focus.state', 'focus'],
    ['fps.current', 'fps'],
    ['homeAssistant.entities', 'homeAssistant'],
  ])('%s refetches on a %s socket frame, at the shared minimum interval', async (topic, ws) => {
    const { topics, dispatch, mux, frame } = setup([topic]);
    const got: TopicMessage[] = [];
    expect(topics.subscribe(topic, (m) => got.push(m)).ok).toBe(true);
    expect(mux.subscribe).toHaveBeenCalledWith(ws, expect.any(Function));
    await vi.advanceTimersByTimeAsync(0);
    expect(dispatch).toHaveBeenCalledWith(topic);
    frame(ws);
    frame(ws);
    await vi.advanceTimersByTimeAsync(0);
    expect(dispatch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(TOPIC_MIN_INTERVAL_MS);
    expect(dispatch).toHaveBeenCalledTimes(2);
    expect(got).toHaveLength(2);
  });

  it('fps.current holds the service trace on only while subscribed: the socket topic opens with the first listener and closes with the last', () => {
    const { topics, mux } = setup(['fps.current']);
    const a = topics.subscribe('fps.current', () => {});
    const b = topics.subscribe('fps.current', () => {});
    expect(mux.subscribe).toHaveBeenCalledTimes(1);
    expect(mux.subscribe).toHaveBeenCalledWith('fps', expect.any(Function));
    if (a.ok) topics.unsubscribe(a.id);
    expect(mux.unsubscribe).not.toHaveBeenCalled();
    if (b.ok) topics.unsubscribe(b.id);
    expect(mux.unsubscribe).toHaveBeenCalledWith('fps', expect.any(Function));
  });

  it('a widget render capture reads fps.current without ever subscribing to the socket topic that starts the trace', async () => {
    setRenderCapture('capture-1');
    try {
      const { topics, mux, dispatch } = setup(['fps.current', 'focus.state']);
      expect(topics.subscribe('fps.current', () => {}).ok).toBe(true);
      expect(topics.subscribe('focus.state', () => {}).ok).toBe(true);
      await vi.advanceTimersByTimeAsync(0);
      expect(dispatch).toHaveBeenCalledWith('fps.current');
      expect(mux.subscribe.mock.calls.map((c) => c[0])).toEqual(['focus']);
    } finally {
      setRenderCapture(null);
    }
  });

  it('cooling.state listens to both the change topic and the realtime stream and releases both', async () => {
    const { topics, mux } = setup(['cooling.state']);
    const sub = topics.subscribe('cooling.state', () => {});
    expect(sub.ok).toBe(true);
    expect(mux.subscribe.mock.calls.map((c) => c[0]).sort()).toEqual(['cooling', 'cooling-realtime']);
    if (sub.ok) topics.unsubscribe(sub.id);
    expect(mux.unsubscribe.mock.calls.map((c) => c[0]).sort()).toEqual(['cooling', 'cooling-realtime']);
  });

  it('refuses an unknown topic and an ungranted one without touching the socket', () => {
    const { topics, mux, dispatch } = setup(['media.nowPlaying']);
    expect(topics.subscribe('fps', () => {})).toEqual({ ok: false, error: "unknown topic 'fps'" });
    expect(topics.subscribe('cooling.state', () => {}).ok).toBe(false);
    expect(topics.subscribe('constructor', () => {}).ok).toBe(false);
    const r = topics.subscribe('displays.list', () => {});
    expect(r).toEqual({ ok: false, error: "topic 'displays.list' not in manifest dispatch allowlist" });
    expect(mux.subscribe).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('delivers the action result on subscribe and on a change frame', async () => {
    const { topics, dispatch, mux, frame } = setup(['media.nowPlaying']);
    const got: TopicMessage[] = [];
    expect(topics.subscribe('media.nowPlaying', (m) => got.push(m)).ok).toBe(true);
    expect(mux.subscribe).toHaveBeenCalledWith('media', expect.any(Function));
    await vi.advanceTimersByTimeAsync(0);
    expect(dispatch).toHaveBeenCalledWith('media.nowPlaying');
    expect(got).toEqual([{ ok: true, result: { n: 1 } }]);
    await vi.advanceTimersByTimeAsync(TOPIC_MIN_INTERVAL_MS);
    frame('media');
    await vi.advanceTimersByTimeAsync(0);
    expect(got).toHaveLength(2);
  });

  it('pushes a media.nowPlaying change, a stop, and nothing for an identical read, with no polling', async () => {
    const track = (title: string, positionMs: number) => ({ song: { title, artist: 'A', album: 'B' }, playback: { playing: true, positionMs, durationMs: 200_000, playbackRate: 1 } });
    const reads = [track('One', 1000), track('Two', 0), track('Two', 0), null];
    const dispatch = vi.fn().mockImplementation(async () => ({ ok: true, result: reads.shift() }));
    const { topics, frame } = setup(['media.nowPlaying'], dispatch);
    const got: TopicMessage[] = [];
    topics.subscribe('media.nowPlaying', (m) => got.push(m));
    await vi.advanceTimersByTimeAsync(0);
    expect(got).toEqual([{ ok: true, result: track('One', 1000) }]);
    // Within the safety period nothing refetches on its own: only a socket frame does.
    await vi.advanceTimersByTimeAsync(10_000);
    expect(dispatch).toHaveBeenCalledTimes(1);
    frame('media');
    await vi.advanceTimersByTimeAsync(TOPIC_MIN_INTERVAL_MS);
    expect(got.at(-1)).toEqual({ ok: true, result: track('Two', 0) });
    frame('media');
    await vi.advanceTimersByTimeAsync(TOPIC_MIN_INTERVAL_MS);
    expect(got).toHaveLength(2);
    frame('media');
    await vi.advanceTimersByTimeAsync(TOPIC_MIN_INTERVAL_MS);
    expect(got.at(-1)).toEqual({ ok: true, result: null });
    expect(dispatch).toHaveBeenCalledTimes(4);
  });

  it('coalesces a burst of frames to one trailing fetch per interval', async () => {
    const { topics, dispatch, frame } = setup(['displays.list']);
    topics.subscribe('displays.list', () => {});
    await vi.advanceTimersByTimeAsync(0);
    for (let i = 0; i < 50; i++) frame('displays');
    await vi.advanceTimersByTimeAsync(TOPIC_MIN_INTERVAL_MS - 1);
    expect(dispatch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2);
    expect(dispatch).toHaveBeenCalledTimes(2);
  });

  it('surfaces a failed dispatch once, then recovers', async () => {
    const dispatch = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValue({ ok: true, result: 5 });
    const { topics, frame } = setup(['media.nowPlaying'], dispatch);
    const got: TopicMessage[] = [];
    topics.subscribe('media.nowPlaying', (m) => got.push(m));
    await vi.advanceTimersByTimeAsync(0);
    frame('media');
    await vi.advanceTimersByTimeAsync(TOPIC_MIN_INTERVAL_MS);
    frame('media');
    await vi.advanceTimersByTimeAsync(TOPIC_MIN_INTERVAL_MS);
    expect(got).toEqual([{ ok: false, error: "topic 'media.nowPlaying' unavailable" }, { ok: true, result: 5 }]);
  });

  it('unsubscribe and dispose stop delivery and release the socket topic', async () => {
    const { topics, mux, frame, dispatch } = setup(['media.nowPlaying']);
    const r = topics.subscribe('media.nowPlaying', () => {});
    await vi.advanceTimersByTimeAsync(0);
    if (r.ok) topics.unsubscribe(r.id);
    expect(mux.unsubscribe).toHaveBeenCalledWith('media', expect.any(Function));
    frame('media');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(dispatch).toHaveBeenCalledTimes(1);
    topics.subscribe('media.nowPlaying', () => {});
    topics.dispose();
    expect(mux.unsubscribe).toHaveBeenCalledTimes(2);
  });

  it('caps subscriptions per worker', () => {
    const { topics } = setup(['media.nowPlaying']);
    for (let i = 0; i < MAX_TOPIC_SUBSCRIPTIONS; i++) expect(topics.subscribe('media.nowPlaying', () => {}).ok).toBe(true);
    expect(topics.subscribe('media.nowPlaying', () => {})).toEqual({ ok: false, error: 'too many topic subscriptions' });
  });

  it('shares one refetch among every subscriber of an app topic, across workers', async () => {
    const { topics, dispatch, frame } = setup(['displays.list']);
    const other = createAppTopics({ appId: 'com.test.a', getAllowed: () => ['displays.list'], dispatch, getMux: () => null });
    const a: TopicMessage[] = [];
    const b: TopicMessage[] = [];
    const c: TopicMessage[] = [];
    topics.subscribe('displays.list', (m) => a.push(m));
    topics.subscribe('displays.list', (m) => b.push(m));
    await vi.advanceTimersByTimeAsync(0);
    other.subscribe('displays.list', (m) => c.push(m));
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(a).toHaveLength(1);
    expect(b).toHaveLength(1);
    expect(c).toEqual(a);
    await vi.advanceTimersByTimeAsync(TOPIC_MIN_INTERVAL_MS);
    frame('displays');
    await vi.advanceTimersByTimeAsync(0);
    expect(dispatch).toHaveBeenCalledTimes(2);
    expect(c).toHaveLength(2);
  });

  it('keeps apps apart and releases the socket only with the last subscriber', async () => {
    const { topics, dispatch, mux } = setup(['media.nowPlaying']);
    const otherApp = createAppTopics({ appId: 'com.test.b', getAllowed: () => ['media.nowPlaying'], dispatch, getMux: () => mux });
    const r1 = topics.subscribe('media.nowPlaying', () => {});
    const r2 = topics.subscribe('media.nowPlaying', () => {});
    otherApp.subscribe('media.nowPlaying', () => {});
    expect(mux.subscribe).toHaveBeenCalledTimes(2);
    if (r1.ok) topics.unsubscribe(r1.id);
    expect(mux.unsubscribe).not.toHaveBeenCalled();
    if (r2.ok) topics.unsubscribe(r2.id);
    expect(mux.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('does not deliver a successful result identical to the last one', async () => {
    const dispatch = vi.fn().mockResolvedValue({ ok: true, result: { same: true } });
    const { topics, frame } = setup(['media.nowPlaying'], dispatch);
    const got: TopicMessage[] = [];
    topics.subscribe('media.nowPlaying', (m) => got.push(m));
    await vi.advanceTimersByTimeAsync(0);
    for (let i = 0; i < 3; i++) { frame('media'); await vi.advanceTimersByTimeAsync(TOPIC_MIN_INTERVAL_MS); }
    expect(dispatch.mock.calls.length).toBeGreaterThan(2);
    expect(got).toHaveLength(1);
  });

  it('attaches to a socket that appears after subscribe, then stops fast polling', async () => {
    const dispatch = vi.fn().mockResolvedValue({ ok: true, result: 1 });
    let mux: { subscribe: ReturnType<typeof vi.fn>; unsubscribe: ReturnType<typeof vi.fn> } | null = null;
    const topics = createAppTopics({ appId: 'com.test.a', getAllowed: () => ['media.nowPlaying'], dispatch, getMux: () => mux });
    topics.subscribe('media.nowPlaying', () => {});
    await vi.advanceTimersByTimeAsync(0);
    mux = { subscribe: vi.fn(), unsubscribe: vi.fn() };
    topics.attachMux();
    expect(mux.subscribe).toHaveBeenCalledWith('media', expect.any(Function));
    const before = dispatch.mock.calls.length;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(dispatch.mock.calls.length - before).toBeLessThanOrEqual(1);
  });

  it('never refreshes displays.list faster than 30 seconds without a socket', async () => {
    const dispatch = vi.fn().mockResolvedValue({ ok: true, result: 1 });
    const topics = createAppTopics({ appId: 'com.test.a', getAllowed: () => ['displays.list'], dispatch, getMux: () => null });
    topics.subscribe('displays.list', () => {});
    await vi.advanceTimersByTimeAsync(29_000);
    expect(dispatch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_500);
    expect(dispatch).toHaveBeenCalledTimes(2);
  });

  it('polls media slowly when there is no socket', async () => {
    const dispatch = vi.fn().mockResolvedValue({ ok: true, result: 1 });
    const topics = createAppTopics({ appId: 'com.test.a', getAllowed: () => ['media.nowPlaying'], dispatch, getMux: () => null });
    topics.subscribe('media.nowPlaying', () => {});
    await vi.advanceTimersByTimeAsync(5_000);
    expect(dispatch).toHaveBeenCalledTimes(2);
  });
});
