import { describe, expect, it, vi } from 'vitest';
import {
  createLocalAssistDashboardLoader,
  DEFAULT_ASSIST_DASHBOARD_ENTRY_URL,
  type AssistDashboardModule,
} from './assistDashboardLoader';

describe('AssistDashboardLoader', () => {
  it('loads the local assist dashboard entry through the typed loader interface', async () => {
    const mountFn = vi.fn(() => ({ unmount: vi.fn() }));
    const importer = vi.fn(async (url: string): Promise<AssistDashboardModule> => {
      expect(url).toBe(DEFAULT_ASSIST_DASHBOARD_ENTRY_URL);
      return { mount: mountFn };
    });

    const loader = createLocalAssistDashboardLoader({ importer });
    const mod = await loader.load({
      webCommit: 'a'.repeat(40),
      bundleIntegrityDigest: 'sha384-test',
    });

    expect(importer).toHaveBeenCalledTimes(1);
    expect(mod.mount).toBe(mountFn);
  });

  it('fails closed when the loaded module does not export mount()', async () => {
    const loader = createLocalAssistDashboardLoader({
      importer: async () => ({}),
    });

    await expect(
      loader.load({
        webCommit: 'a'.repeat(40),
        bundleIntegrityDigest: 'sha384-test',
      }),
    ).rejects.toThrow(/mount/i);
  });
});
