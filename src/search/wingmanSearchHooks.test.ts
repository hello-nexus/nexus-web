import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

// A cold module graph per flavor is slow under load.
vi.setConfig({ testTimeout: 30_000 });

// The palette's Wingman hooks are chosen when the module loads, so each flavor gets a fresh module graph.
const build = vi.hoisted(() => ({ wingman: false }));
vi.mock('../lib/wingmanBuild', () => ({ get WINGMAN_BUILD() { return build.wingman; } }));

const clients = vi.hoisted(() => ({ ask: vi.fn(), status: vi.fn(), setup: vi.fn() }));
vi.mock('../hooks/useWingmanAsk', () => ({ useWingmanAsk: clients.ask }));
vi.mock('../hooks/useWingmanStatus', () => ({ useWingmanStatus: clients.status }));
vi.mock('../hooks/useLocalAssistantSetup', () => ({ useLocalAssistantSetup: clients.setup }));

async function load(wingman: boolean) {
  build.wingman = wingman;
  vi.resetModules();
  return import('./wingmanSearchHooks');
}

describe('the palette Wingman hooks in the public flavor', () => {
  it('are idle and never reach the ask, status or local-setup clients', async () => {
    const hooks = await load(false);
    const ask = renderHook(() => hooks.useSearchWingmanAsk()).result.current;
    const status = renderHook(() => hooks.useSearchWingmanStatus(true)).result.current;
    const local = renderHook(() => hooks.useSearchLocalSetup(true)).result.current;

    expect(ask.state).toBe('idle');
    expect(ask.exchange).toBeNull();
    await expect(ask.ask('hello')).resolves.toBeNull();
    expect(status.status).toBeNull();
    expect(status.pending).toBeNull();
    expect(local.setup).toBeNull();
    expect(clients.ask).not.toHaveBeenCalled();
    expect(clients.status).not.toHaveBeenCalled();
    expect(clients.setup).not.toHaveBeenCalled();
  });
});

describe('the palette Wingman hooks in a Wingman build', () => {
  it('are the real clients', async () => {
    const hooks = await load(true);
    expect(hooks.useSearchWingmanAsk).toBe(clients.ask);
    expect(hooks.useSearchWingmanStatus).toBe(clients.status);
    expect(hooks.useSearchLocalSetup).toBe(clients.setup);
  });
});
