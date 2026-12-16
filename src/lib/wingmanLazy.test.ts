import { afterEach, describe, expect, it, vi } from 'vitest';

// The lazy surfaces are chosen from the build define when the module loads.
async function load(wingman: boolean) {
  vi.stubGlobal('__WINGMAN_BUILD__', wingman);
  vi.resetModules();
  return import('./wingmanLazy');
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('wingmanLazy', () => {
  it('has no Wingman surface to load in the public flavor', async () => {
    const lazy = await load(false);
    expect(lazy.WingmanPage).toBeNull();
    expect(lazy.WingmanConfirmHost).toBeNull();
    expect(lazy.WingmanTab).toBeNull();
  });

  it('loads them in a Wingman build', async () => {
    const lazy = await load(true);
    expect(lazy.WingmanPage).not.toBeNull();
    expect(lazy.WingmanConfirmHost).not.toBeNull();
    expect(lazy.WingmanTab).not.toBeNull();
  });
});
