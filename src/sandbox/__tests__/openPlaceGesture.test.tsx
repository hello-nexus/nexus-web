// nexus.open is gated on the user's own action on the app, tracked per worker through RemoteTree's onGesture,
// so it holds across a keep-alive remount and for the app's menus, popovers and prompts (SDK components too).

import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';

interface SpawnedApi { dispatch: (action: string, args?: Record<string, unknown>) => Promise<unknown> }

const gesture: { current?: (event: string) => void } = {};

async function loadSandbox() {
  vi.resetModules();
  const spawnSpy = vi.fn(() => ({
    receiver: { connection: { mutate: vi.fn() }, subscribe: vi.fn(), root: { children: [] } },
    update: vi.fn(),
    dispose: vi.fn(),
  }));
  vi.doMock('../host', () => ({ spawnSandboxedWidget: spawnSpy }));
  vi.doMock('../RemoteTree', () => ({
    RemoteTree: (p: { onGesture?: (event: string) => void }) => { gesture.current = p.onGesture; return null; },
  }));
  const { SandboxedWidget } = await import('../SandboxedWidget');
  const { createAppDispatch } = await import('../appDispatch');
  const { onOpenPlace } = await import('../appOpenPlace');
  return { SandboxedWidget, spawnSpy, createAppDispatch, onOpenPlace };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.doUnmock('../host');
  vi.doUnmock('../RemoteTree');
  vi.doUnmock('../../api/service');
});

describe('nexus.open from a sandboxed widget', () => {
  it('goes through after any user action on the app, including a pick or confirm from a portaled menu or prompt', async () => {
    const postService = vi.fn().mockResolvedValue({ ok: true, result: { ok: true, place: 'cooling' } });
    vi.doMock('../../api/service', () => ({ postService }));
    const { SandboxedWidget, spawnSpy, createAppDispatch, onOpenPlace } = await loadSandbox();
    const seen = vi.fn();
    onOpenPlace(seen);
    render(<SandboxedWidget runtimeUrl="blob:rt" entryUrl="blob:e" widgetId="app-o" instanceId="i-o" onDispatch={createAppDispatch({ appId: 'app-o', allowed: ['nexus.open'] })} />);
    const api = (spawnSpy.mock.calls[0] as unknown as [string, string, { api: SpawnedApi }])[2].api;

    await api.dispatch('nexus.open', { place: 'cooling' });
    expect(postService).not.toHaveBeenCalled();
    for (const event of ['select', 'change', 'confirm', 'press']) {
      act(() => { gesture.current!(event); });
      await api.dispatch('nexus.open', { place: 'cooling' });
    }
    expect(postService).toHaveBeenCalledTimes(4);
    expect(seen).toHaveBeenCalledTimes(4);

    act(() => { gesture.current!('press'); });
    vi.advanceTimersByTime(6_000);
    await api.dispatch('nexus.open', { place: 'cooling' });
    expect(postService).toHaveBeenCalledTimes(4);
  });

  it('keeps working after a keep-alive remount, through the newest mount\'s dispatcher, and not through the old disposed one', async () => {
    const postService = vi.fn().mockResolvedValue({ ok: true, result: { ok: true, place: 'cooling' } });
    vi.doMock('../../api/service', () => ({ postService }));
    const { SandboxedWidget, spawnSpy, createAppDispatch, onOpenPlace } = await loadSandbox();
    onOpenPlace(() => {});
    const first = createAppDispatch({ appId: 'app-m', allowed: ['nexus.open'] });
    const props = { runtimeUrl: 'blob:rt', entryUrl: 'blob:e', widgetId: 'app-m', instanceId: 'i-m' };
    const a = render(<SandboxedWidget {...props} onDispatch={first} />);
    const api = (spawnSpy.mock.calls[0] as unknown as [string, string, { api: SpawnedApi }])[2].api;
    a.unmount();
    first.dispose();
    render(<SandboxedWidget {...props} onDispatch={createAppDispatch({ appId: 'app-m', allowed: ['nexus.open'] })} />);
    expect(spawnSpy).toHaveBeenCalledTimes(1);

    act(() => { gesture.current!('press'); });
    expect(await api.dispatch('nexus.open', { place: 'cooling' })).toMatchObject({ ok: true });
    expect(postService).toHaveBeenCalledTimes(1);
  });
});
