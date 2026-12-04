// A detached preview runs live but is attached to no placement: dispatch needs a fresh user press, local state is
// never read or written, usage telemetry stays off, and topics (reads) stay live.
import { describe, it, expect, vi, afterEach } from 'vitest';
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
  const gesture: { fire: (event: string) => void } = { fire: () => {} };
  vi.doMock('../host', () => ({ spawnSandboxedWidget: spawnSpy }));
  vi.doMock('../RemoteTree', () => ({ RemoteTree: ({ onGesture }: { onGesture: (event: string) => void }) => { gesture.fire = onGesture; return null; } }));
  vi.doMock('../../hooks/useMultiplexSocket', () => ({ useTopicCallback: () => {}, useMultiplex: () => null }));
  const { SandboxedWidget } = await import('../SandboxedWidget');
  return { SandboxedWidget, spawnSpy, gesture };
}

afterEach(() => {
  cleanup();
  _resetAppTopicsForTests();
  localStorage.clear();
  vi.doUnmock('../host');
  vi.doUnmock('../RemoteTree');
  vi.doUnmock('../../hooks/useMultiplexSocket');
});

describe('SandboxedWidget detached preview', () => {
  it('dispatches only right after a press, never on its own', async () => {
    const { SandboxedWidget, spawnSpy, gesture } = await loadSandbox();
    const onDispatch = vi.fn().mockResolvedValue({ ok: true, result: 1 });
    render(<SandboxedWidget runtimeUrl="blob:rt" entryUrl="blob:v1" widgetId="com.example.a" instanceId="preview:com.example.a" detached onDispatch={onDispatch} dispatchAllow={['lighting.setColor']} />);
    const context = spawnSpy.mock.calls[0][2] as SandboxContext;
    expect(await context.api.dispatch('lighting.setColor', {})).toEqual({ ok: false });
    expect(onDispatch).not.toHaveBeenCalled();
    act(() => gesture.fire('change'));
    expect(await context.api.dispatch('lighting.setColor', {})).toEqual({ ok: true, result: 1 });
    expect(onDispatch).toHaveBeenCalledTimes(1);
    // The window is not spent: a drag keeps sending.
    expect(await context.api.dispatch('lighting.setColor', {})).toEqual({ ok: true, result: 1 });
    expect(onDispatch).toHaveBeenCalledTimes(2);
  });

  it('keeps topics live, reads and writes no local state, and sends no telemetry', async () => {
    const { SandboxedWidget, spawnSpy } = await loadSandbox();
    localStorage.setItem('nexus.sdk.local.com.example.a.preview:com.example.a', JSON.stringify({ stale: true }));
    render(<SandboxedWidget runtimeUrl="blob:rt" entryUrl="blob:v1" widgetId="com.example.a" instanceId="preview:com.example.a" detached onDispatch={vi.fn()} dispatchAllow={['media.nowPlaying']} />);
    const context = spawnSpy.mock.calls[0][2] as SandboxContext;
    expect(context.local).toEqual({});
    context.api.persistLocal({ saved: 1 });
    expect(localStorage.getItem('nexus.sdk.local.com.example.a.preview:com.example.a')).toBe(JSON.stringify({ stale: true }));
    expect(context.api.subscribeTopic).toBeTypeOf('function');
    expect(context.api.track).toBeUndefined();
  });
});
