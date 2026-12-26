// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppManifestCapabilities } from './types';
import type { AppInstalledListing } from './types';
import {
  _resetMarketplaceRegistryForTests,
  _seedMarketplaceRegistryForTests,
  getMarketplaceListing,
  getOffApp,
  isOffMarketplaceType,
  getPreinstalledPageAppTypes,
  isMarketplaceRegistryExpired,
  isMarketplaceIdEnabled,
  loadMarketplaceApps,
  reloadMarketplaceApps,
  typeForMarketplace,
} from './marketplaceRegistry';
import { listInstalledApps } from './api';

vi.mock('./api', () => ({ listInstalledApps: vi.fn() }));
const mockList = vi.mocked(listInstalledApps);

function listing(over: Partial<AppInstalledListing>): AppInstalledListing {
  return {
    id: 'x',
    name: 'X',
    version: '1.0.0',
    surfaces: ['dashboard'],
    capabilities: {} as AppManifestCapabilities,
    source: 'bundled',
    ...over,
  };
}

afterEach(() => { _resetMarketplaceRegistryForTests(); vi.clearAllMocks(); });

describe('getPreinstalledPageAppTypes', () => {
  it('returns only preinstalled apps that ship a page surface', () => {
    _seedMarketplaceRegistryForTests([
      listing({ id: 'com.example.oem', name: 'OEM App', preinstalled: true, page: true }),
      listing({ id: 'a.preinstalled.nopage', name: 'NoPage', preinstalled: true, page: false }),
      listing({ id: 'b.page.not-preinstalled', name: 'Page', preinstalled: false, page: true }),
    ]);
    expect(getPreinstalledPageAppTypes()).toEqual([typeForMarketplace('com.example.oem')]);
  });

  it('is empty on a build that bundles no preinstalled app (non-OEM)', () => {
    _seedMarketplaceRegistryForTests([listing({ id: 'com.example.page', name: 'Page', page: true })]);
    expect(getPreinstalledPageAppTypes()).toEqual([]);
  });
});

describe('isMarketplaceIdEnabled', () => {
  it('is false for an app with no listing', () => {
    expect(isMarketplaceIdEnabled('com.hellonexus.weather')).toBe(false);
  });

  it('is false for a general-purpose SDK app (not preinstalled)', () => {
    _seedMarketplaceRegistryForTests([listing({ id: 'com.hellonexus.weather', name: 'Weather', page: true })]);
    expect(isMarketplaceIdEnabled('com.hellonexus.weather')).toBe(false);
  });

  it('is false when preinstalled but page-less', () => {
    _seedMarketplaceRegistryForTests([listing({ id: 'a.preinstalled.nopage', name: 'NoPage', preinstalled: true, page: false })]);
    expect(isMarketplaceIdEnabled('a.preinstalled.nopage')).toBe(false);
  });

  it('is true for the OEM bake-in app on the machine it was bundled for', () => {
    _seedMarketplaceRegistryForTests([listing({ id: 'com.ibuypower.control', name: 'iBUYPOWER', preinstalled: true, page: true })]);
    expect(isMarketplaceIdEnabled('com.ibuypower.control')).toBe(true);
  });

  it('is true for an app the user installed from the store, page or not', () => {
    _seedMarketplaceRegistryForTests([
      listing({ id: 'com.hyte.account', name: 'HYTE', source: 'user', page: true }),
      listing({ id: 'com.hellonexus.aquarium', name: 'Aquarium', source: 'user', page: false }),
    ]);
    expect(isMarketplaceIdEnabled('com.hyte.account')).toBe(true);
    expect(isMarketplaceIdEnabled('com.hellonexus.aquarium')).toBe(true);
  });
});

describe('reloadMarketplaceApps', () => {
  // The service broadcasts after the install lands, so a read already in flight
  // may have been issued before it. Joining that read reports the app missing,
  // and a layout normalized against it drops the placement.
  it('issues its own read instead of joining one already in flight', async () => {
    let releaseFirst: (res: { apps: AppInstalledListing[]; off: never[]; refused: never[] }) => void = () => {};
    mockList.mockReturnValueOnce(new Promise<{ apps: AppInstalledListing[]; off: never[]; refused: never[] }>(resolve => { releaseFirst = resolve; }));
    mockList.mockResolvedValueOnce({ apps: [listing({ id: 'com.hellonexus.ina', name: 'Ina', source: 'user' })], off: [], refused: [] });

    const inFlight = loadMarketplaceApps();
    const reload = reloadMarketplaceApps();
    releaseFirst({ apps: [], off: [], refused: [] });
    await inFlight;

    expect(await reload).toBe(true);
    expect(mockList).toHaveBeenCalledTimes(2);
    expect(getMarketplaceListing('com.hellonexus.ina')).toBeTruthy();
  });

  it('reads again when a second edit lands during an earlier reload', async () => {
    const id = 'local.wingman.cpu';
    let release!: () => void;
    const stalled = new Promise<void>(resolve => { release = resolve; });
    mockList.mockImplementationOnce(async () => {
      await stalled;
      return { apps: [], off: [], refused: [] };
    });
    mockList.mockResolvedValueOnce({ apps: [listing({ id, contentHash: 'fresh' })], off: [], refused: [] });
    const first = reloadMarketplaceApps();
    await Promise.resolve();
    const second = reloadMarketplaceApps();
    release();
    await Promise.all([first, second]);
    expect(mockList).toHaveBeenCalledTimes(2);
    expect(getMarketplaceListing(id)?.contentHash).toBe('fresh');
  });

  it('coalescing is what it works around: two plain loads share one read', async () => {
    mockList.mockResolvedValue({ apps: [], off: [], refused: [] });

    await Promise.all([loadMarketplaceApps(), loadMarketplaceApps()]);

    expect(mockList).toHaveBeenCalledTimes(1);
  });

  // Several subscribers react to one apps/changed frame; they want one read
  // between them, not one each.
  it('reloads prompted together share one read', async () => {
    mockList.mockResolvedValue({ apps: [], off: [], refused: [] });

    const [a, b] = await Promise.all([reloadMarketplaceApps(), reloadMarketplaceApps()]);

    expect(mockList).toHaveBeenCalledTimes(1);
    expect([a, b]).toEqual([true, true]);
  });

  // The caller refetches its layout on the strength of this answer, so a failed
  // read must report false rather than resolve like a success.
  it('reports false when the read failed, leaving the cache intact', async () => {
    _seedMarketplaceRegistryForTests([listing({ id: 'com.hellonexus.ina', name: 'Ina', source: 'user' })]);
    mockList.mockRejectedValueOnce(new Error('offline'));

    expect(await reloadMarketplaceApps()).toBe(false);
    expect(getMarketplaceListing('com.hellonexus.ina')).toBeTruthy();
  });
});

describe('loadMarketplaceApps after a failed read', () => {
  afterEach(() => { vi.useRealTimers(); });

  // A failed read must not stamp the cache fresh, or the layout reconciler
  // would trust the stale list and drop placed app widgets.
  it('keeps the previous apps and does not advance the freshness stamp', async () => {
    vi.useFakeTimers();
    _seedMarketplaceRegistryForTests([listing({ id: 'com.hellonexus.ina', name: 'Ina', source: 'user' })]);
    vi.advanceTimersByTime(31_000);
    expect(isMarketplaceRegistryExpired()).toBe(true);
    mockList.mockRejectedValueOnce(new Error('offline'));

    await loadMarketplaceApps();

    expect(getMarketplaceListing('com.hellonexus.ina')).toBeTruthy();
    expect(isMarketplaceRegistryExpired()).toBe(true);
  });
});

describe('isMarketplaceIdEnabled for Wingman widgets', () => {
  it('offers a widget Wingman made, which is neither user-installed nor preinstalled', () => {
    _seedMarketplaceRegistryForTests([
      listing({ id: 'local.wingman.cpu', name: 'CPU', source: 'wingman' }),
      listing({ id: 'com.bundled.timer', name: 'Timer', source: 'bundled' }),
    ]);
    expect(isMarketplaceIdEnabled('local.wingman.cpu')).toBe(true);
    expect(isMarketplaceIdEnabled('com.bundled.timer')).toBe(false);
  });
});

describe('apps the service found but did not load', () => {
  const off = { id: 'com.x.dev', name: 'Dev', version: '1.0.0', source: 'local', reason: 'developer_mode_off' };

  it('reads the off list alongside the loaded apps', async () => {
    mockList.mockResolvedValue({ apps: [listing({ id: 'com.x.live', name: 'Live', source: 'user' })], off: [off], refused: [] });
    await loadMarketplaceApps();
    expect(getOffApp('com.x.dev')?.reason).toBe('developer_mode_off');
    expect(isOffMarketplaceType(typeForMarketplace('com.x.dev'))).toBe(true);
    expect(isOffMarketplaceType(typeForMarketplace('com.x.live'))).toBe(false);
  });

  it('forgets an app once it loads', async () => {
    mockList.mockResolvedValueOnce({ apps: [], off: [off], refused: [] });
    await loadMarketplaceApps();
    mockList.mockResolvedValueOnce({ apps: [listing({ id: 'com.x.dev', name: 'Dev', source: 'local', origin: 'local' })], off: [], refused: [] });
    await loadMarketplaceApps();
    expect(isOffMarketplaceType(typeForMarketplace('com.x.dev'))).toBe(false);
  });

  it('offers a side-loaded app in the picker', () => {
    _seedMarketplaceRegistryForTests([listing({ id: 'com.x.dev', name: 'Dev', source: 'local', origin: 'local' })]);
    expect(isMarketplaceIdEnabled('com.x.dev')).toBe(true);
  });
});

describe('Wingman widget sizes', () => {
  it('offers a Wingman widget only the sizes the Wingman policy allows, and defaults to one of them', () => {
    _seedMarketplaceRegistryForTests([
      listing({ id: 'local.wingman.old', source: 'local', origin: 'wingman', sizes: ['1x1', '2x2', '4x2'], defaultSize: '1x1', gridSizes: ['1x1', '2x2'] }),
    ]);
    const got = getMarketplaceListing('local.wingman.old');
    expect(got?.sizes).toEqual(['2x2', '4x2']);
    expect(got?.defaultSize).toBe('2x2');
    expect(got?.gridSizes).toEqual(['2x2']);
  });

  it('shows a Wingman widget that declares only a withdrawn size at the smallest allowed size', () => {
    _seedMarketplaceRegistryForTests([listing({ id: 'local.wingman.tiny', origin: 'wingman', sizes: ['1x1'] })]);
    expect(getMarketplaceListing('local.wingman.tiny')?.sizes).toEqual(['2x2']);
  });

  it('drops the description of a Wingman widget, and keeps the ones of other apps', () => {
    _seedMarketplaceRegistryForTests([
      listing({ id: 'local.wingman.cpu', origin: 'wingman', description: 'live animated chart for any sensor' }),
      listing({ id: 'com.x.store', origin: 'marketplace', description: 'Store text' }),
    ]);
    expect(getMarketplaceListing('local.wingman.cpu')?.description).toBeUndefined();
    expect(getMarketplaceListing('com.x.store')?.description).toBe('Store text');
  });

  it('leaves Marketplace and side-loaded apps with their own sizes', () => {
    _seedMarketplaceRegistryForTests([
      listing({ id: 'com.x.store', origin: 'marketplace', sizes: ['1x1', '2x2'] }),
      listing({ id: 'com.x.dev', source: 'local', origin: 'local', sizes: ['1x1'] }),
    ]);
    expect(getMarketplaceListing('com.x.store')?.sizes).toEqual(['1x1', '2x2']);
    expect(getMarketplaceListing('com.x.dev')?.sizes).toEqual(['1x1']);
  });
});
