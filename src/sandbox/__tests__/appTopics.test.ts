import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_TOPICS, MAX_TOPIC_SUBSCRIPTIONS, TOPIC_MIN_INTERVAL_MS, createAppTopics, type TopicMessage } from '../appTopics';

function setup(allowed: string[], dispatch = vi.fn().mockResolvedValue({ ok: true, result: { n: 1 } })) {
  const listeners = new Map<string, Set<() => void>>();
  const mux = {
    subscribe: vi.fn((t: string, l: () => void) => { (listeners.get(t) ?? listeners.set(t, new Set()).get(t)!).add(l); }),
    unsubscribe: vi.fn((t: string, l: () => void) => { listeners.get(t)?.delete(l); }),
  };
  const topics = createAppTopics({ getAllowed: () => allowed, dispatch, getMux: () => mux });
  const frame = (t: string) => { for (const l of [...(listeners.get(t) ?? [])]) l(); };
  return { topics, dispatch, mux, frame };
}

describe('createAppTopics', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('the allowlist is explicit and excludes fps, cooling and lighting', () => {
    expect(Object.keys(APP_TOPICS).sort()).toEqual(['displays.list', 'media.nowPlaying']);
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

  it('polls slowly when there is no socket', async () => {
    const dispatch = vi.fn().mockResolvedValue({ ok: true, result: 1 });
    const topics = createAppTopics({ getAllowed: () => ['media.nowPlaying'], dispatch, getMux: () => null });
    topics.subscribe('media.nowPlaying', () => {});
    await vi.advanceTimersByTimeAsync(5_000);
    expect(dispatch).toHaveBeenCalledTimes(2);
  });
});
