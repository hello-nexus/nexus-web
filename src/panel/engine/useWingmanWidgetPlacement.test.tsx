import { act, render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const registrySubs = vi.hoisted(() => new Set<() => void>());
const listingsMissing = vi.hoisted(() => new Set<string>());
const reloadMarketplaceApps = vi.hoisted(() => vi.fn(() => Promise.resolve(true)));
vi.mock('../../widgets/marketplaceRegistry', () => ({
  reloadMarketplaceApps: () => reloadMarketplaceApps(),
  getMarketplaceListing: (id: string) => (id.startsWith('local.wingman.') && !listingsMissing.has(id)
    ? { id, name: id, version: '1.0.0', sizes: ['2x2', '4x2'], defaultSize: '2x2', source: 'wingman', singleInstance: id.endsWith('.single') }
    : undefined),
  subscribeMarketplaceRegistry: (fn: () => void) => { registrySubs.add(fn); return () => registrySubs.delete(fn); },
  typeForMarketplace: (id: string) => `app:${id}`,
}));
vi.mock('../widgets/registry', () => ({ lookupApp: () => undefined }));

import type { PanelLayout } from '../types';
import { useWingmanWidgetPlacement } from './useWingmanWidgetPlacement';
import { enqueuePlacement, pendingPlacements, resetPlacementQueueForTests } from './wingmanPlacementQueue';

const empty: PanelLayout = { layoutSchemaVersion: 1, surface: 'desktop', pages: [{ id: 'p1', widgets: [] }] };
const capacity = { gridCols: 4, pageRows: 4 };

function mount(opts: { enabled?: boolean; layoutLoaded?: boolean; layout?: PanelLayout; onDropped?: (a: string, n: string) => void } = {}) {
  const setLayout = vi.fn();
  function Probe() {
    useWingmanWidgetPlacement({ enabled: opts.enabled ?? true, layoutLoaded: opts.layoutLoaded ?? true, layout: opts.layout ?? empty, setLayout, capacity, onDropped: opts.onDropped });
    return null;
  }
  render(<Probe />);
  return setLayout;
}

const settle = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

beforeEach(() => {
  resetPlacementQueueForTests();
  listingsMissing.clear();
  registrySubs.clear();
  reloadMarketplaceApps.mockReset();
  reloadMarketplaceApps.mockResolvedValue(true);
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
});

describe('useWingmanWidgetPlacement', () => {
  it('places a request that was queued before the dashboard mounted', async () => {
    enqueuePlacement({ requestId: 'r1', appId: 'local.wingman.cpu', size: '4x2' });
    const setLayout = mount();
    await settle();
    expect(setLayout).toHaveBeenCalledTimes(1);
    expect(setLayout.mock.calls[0][0].pages[0].widgets[0]).toMatchObject({ type: 'app:local.wingman.cpu', size: '4x2', col: 0, row: 0 });
    expect(pendingPlacements()).toEqual([]);
  });

  it('places a request queued while the dashboard is open', async () => {
    const setLayout = mount();
    await settle();
    act(() => { enqueuePlacement({ requestId: 'r2', appId: 'local.wingman.cpu' }); });
    await settle();
    expect(setLayout).toHaveBeenCalledTimes(1);
  });

  it('builds each request of one pass on the previous one', async () => {
    enqueuePlacement({ requestId: 'a', appId: 'local.wingman.cpu', size: '2x2' });
    enqueuePlacement({ requestId: 'b', appId: 'local.wingman.gpu', size: '2x2' });
    const setLayout = mount();
    await settle();
    expect(setLayout).toHaveBeenCalledTimes(2);
    expect(setLayout.mock.calls[1][0].pages[0].widgets.map((w: { type: string }) => w.type)).toEqual(['app:local.wingman.cpu', 'app:local.wingman.gpu']);
  });

  it('keeps the request queued when the registry reload fails, and places it on the next trigger', async () => {
    reloadMarketplaceApps.mockResolvedValueOnce(false);
    enqueuePlacement({ requestId: 'r3', appId: 'local.wingman.cpu' });
    const setLayout = mount();
    await settle();
    expect(setLayout).not.toHaveBeenCalled();
    expect(pendingPlacements()).toHaveLength(1);
    act(() => { window.dispatchEvent(new Event('focus')); });
    await settle();
    expect(setLayout).toHaveBeenCalledTimes(1);
  });

  it('leaves the request for a focused window when this one is not focused', async () => {
    vi.mocked(document.hasFocus).mockReturnValue(false);
    enqueuePlacement({ requestId: 'r4', appId: 'local.wingman.cpu' });
    const setLayout = mount();
    await settle();
    expect(setLayout).not.toHaveBeenCalled();
    expect(pendingPlacements()).toHaveLength(1);
    vi.mocked(document.hasFocus).mockReturnValue(true);
    act(() => { window.dispatchEvent(new Event('focus')); });
    await settle();
    expect(setLayout).toHaveBeenCalledTimes(1);
  });

  it('does nothing without a dashboard or before the layout loads', async () => {
    enqueuePlacement({ requestId: 'r5', appId: 'local.wingman.cpu' });
    const off = mount({ enabled: false });
    const loading = mount({ layoutLoaded: false });
    await settle();
    expect(off).not.toHaveBeenCalled();
    expect(loading).not.toHaveBeenCalled();
    expect(pendingPlacements()).toHaveLength(1);
  });

  it('leaves a request queued while its listing is not loaded, then places it', async () => {
    listingsMissing.add('local.wingman.cpu');
    enqueuePlacement({ requestId: 'r6', appId: 'local.wingman.cpu' });
    const setLayout = mount();
    await settle();
    expect(setLayout).not.toHaveBeenCalled();
    expect(pendingPlacements()).toHaveLength(1);
    listingsMissing.clear();
    act(() => { registrySubs.forEach(fn => fn()); });
    await settle();
    expect(setLayout).toHaveBeenCalledTimes(1);
  });

  it('reports a request that found no room or was already placed', async () => {
    const full: PanelLayout = { layoutSchemaVersion: 1, surface: 'desktop', pages: [{ id: 'p1', widgets: [{ id: 'big', type: 'x', size: '4x4', col: 0, row: 0 }, { id: 'one', type: 'app:local.wingman.single', size: '2x2', col: 0, row: 0 }] }] };
    enqueuePlacement({ requestId: 'a', appId: 'local.wingman.cpu' });
    enqueuePlacement({ requestId: 'b', appId: 'local.wingman.single' });
    const onDropped = vi.fn();
    const setLayout = mount({ layout: full, onDropped });
    await settle();
    expect(setLayout).not.toHaveBeenCalled();
    expect(onDropped.mock.calls.map(c => c[0])).toEqual(['local.wingman.cpu', 'local.wingman.single']);
  });

  it('reports a request that expired before a dashboard opened', async () => {
    enqueuePlacement({ requestId: 'old', appId: 'local.wingman.cpu' }, Date.now() - 11 * 60 * 1000);
    const onDropped = vi.fn();
    mount({ onDropped });
    await settle();
    expect(onDropped).toHaveBeenCalledWith('local.wingman.cpu', 'local.wingman.cpu');
  });
});
