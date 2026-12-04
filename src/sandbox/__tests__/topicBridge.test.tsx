// Host bridge for useTopic: the manifest dispatch allowlist gates a topic, the worker only ever sees the dispatch result, and a preview gets no bridge.
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import { _resetAppTopicsForTests } from '../appTopics';
import type { SandboxContext } from '../host';

async function loadSandbox() {
  vi.resetModules();
  const spawnSpy = vi.fn(() => ({
    receiver: { connection: { mutate: vi.fn() }, subscribe: vi.fn(), root: { children: [] } },
    update: vi.fn(),
    dispose: vi.fn(),
  }));
  const frames = new Map<string, Set<() => void>>();
  const mux = {
    connected: true,
    subscribe: vi.fn((t: string, l: () => void) => { (frames.get(t) ?? frames.set(t, new Set()).get(t)!).add(l); }),
    unsubscribe: vi.fn((t: string, l: () => void) => { frames.get(t)?.delete(l); }),
  };
  vi.doMock('../host', () => ({ spawnSandboxedWidget: spawnSpy }));
  vi.doMock('../RemoteTree', () => ({ RemoteTree: () => null }));
  vi.doMock('../../hooks/useMultiplexSocket', () => ({ useTopicCallback: () => {}, useMultiplex: () => mux }));
  const { SandboxedWidget } = await import('../SandboxedWidget');
  return { SandboxedWidget, spawnSpy, mux, emit: (t: string) => { for (const l of [...(frames.get(t) ?? [])]) l(); } };
}

describe('SandboxedWidget topic bridge', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    cleanup();
    _resetAppTopicsForTests();
    vi.useRealTimers();
    vi.doUnmock('../host');
    vi.doUnmock('../RemoteTree');
    vi.doUnmock('../../hooks/useMultiplexSocket');
  });

  it('refuses an ungranted topic and never subscribes the socket or dispatches', async () => {
    const { SandboxedWidget, spawnSpy, mux } = await loadSandbox();
    const onDispatch = vi.fn().mockResolvedValue({ ok: true, result: 1 });
    render(<SandboxedWidget runtimeUrl="blob:rt" entryUrl="blob:v1" widgetId="com.example.a" instanceId="i" onDispatch={onDispatch} dispatchAllow={['displays.list']} />);
    const context = spawnSpy.mock.calls[0][2] as SandboxContext;
    const res = await context.api.subscribeTopic!('media.nowPlaying', () => {});
    expect(res).toEqual({ ok: false, error: "topic 'media.nowPlaying' not in manifest dispatch allowlist" });
    expect(mux.subscribe).not.toHaveBeenCalled();
    expect(onDispatch).not.toHaveBeenCalled();
  });

  it('delivers the dispatch result of a granted topic and re-fetches on a socket frame', async () => {
    const { SandboxedWidget, spawnSpy, emit } = await loadSandbox();
    let n = 0;
    const onDispatch = vi.fn().mockImplementation(async () => ({ ok: true, result: { variant: ++n } }));
    render(<SandboxedWidget runtimeUrl="blob:rt" entryUrl="blob:v1" widgetId="com.example.b" instanceId="i" onDispatch={onDispatch} dispatchAllow={['media.nowPlaying']} />);
    const context = spawnSpy.mock.calls[0][2] as SandboxContext;
    const got: unknown[] = [];
    const res = await context.api.subscribeTopic!('media.nowPlaying', (m) => got.push(m));
    expect(res.ok).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    emit('media');
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    expect(onDispatch).toHaveBeenCalledWith('media.nowPlaying');
    expect(got).toEqual([{ ok: true, result: { variant: 1 } }, { ok: true, result: { variant: 2 } }]);
  });

  it('exposes no topic bridge in preview', async () => {
    const { SandboxedWidget, spawnSpy } = await loadSandbox();
    render(<SandboxedWidget runtimeUrl="blob:rt" entryUrl="blob:v1" widgetId="com.example.a" instanceId="i" preview dispatchAllow={['media.nowPlaying']} />);
    const context = spawnSpy.mock.calls[0][2] as SandboxContext;
    expect(context.api.subscribeTopic).toBeUndefined();
  });

  it('releases the socket topic when the worker is disposed after the keep-alive window', async () => {
    const { SandboxedWidget, spawnSpy, mux } = await loadSandbox();
    const onDispatch = vi.fn().mockResolvedValue({ ok: true, result: 1 });
    const view = render(<SandboxedWidget runtimeUrl="blob:rt" entryUrl="blob:v1" widgetId="com.example.a" instanceId="i" onDispatch={onDispatch} dispatchAllow={['media.nowPlaying']} />);
    const context = spawnSpy.mock.calls[0][2] as SandboxContext;
    await context.api.subscribeTopic!('media.nowPlaying', () => {});
    view.unmount();
    act(() => { vi.advanceTimersByTime(3000); });
    expect(mux.unsubscribe).toHaveBeenCalledWith('media', expect.any(Function));
  });
});
