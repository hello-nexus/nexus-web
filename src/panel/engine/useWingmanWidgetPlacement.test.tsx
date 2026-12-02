import { act, render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const reloadMarketplaceApps = vi.fn(() => Promise.resolve(true));
vi.mock('../../widgets/marketplaceRegistry', () => ({
  reloadMarketplaceApps: () => reloadMarketplaceApps(),
  getMarketplaceListing: (id: string) => (id === 'local.wingman.cpu'
    ? { id, name: 'CPU', version: '1.0.0', sizes: ['2x2', '4x2'], defaultSize: '2x2', source: 'wingman' }
    : undefined),
  typeForMarketplace: (id: string) => `app:${id}`,
}));
vi.mock('../widgets/registry', () => ({ lookupApp: () => undefined }));

import { MultiplexContext, type MultiplexContextValue } from '../../hooks/useMultiplexSocket';
import { WINGMAN_WIDGETS_TOPIC, type WingmanWidgetFrame } from '../../api/wingmanWidgets';
import type { PanelLayout } from '../types';
import { useWingmanWidgetPlacement } from './useWingmanWidgetPlacement';
import { resetPlacementClaimsForTests } from './wingmanPlacement';

const layout: PanelLayout = { layoutSchemaVersion: 1, surface: 'desktop', pages: [{ id: 'p1', widgets: [] }] };
const capacity = { gridCols: 4, pageRows: 4 };

function mount(opts: { enabled?: boolean; layoutLoaded?: boolean } = {}) {
  const setLayout = vi.fn();
  const listeners = new Set<(data: unknown) => void>();
  const ctx = {
    subscribe: (topic: string, fn: (data: unknown) => void) => { if (topic === WINGMAN_WIDGETS_TOPIC) listeners.add(fn); },
    unsubscribe: (_topic: string, fn: (data: unknown) => void) => { listeners.delete(fn); },
    connected: true,
    transport: 'lan',
  } as unknown as MultiplexContextValue;
  function Probe() {
    useWingmanWidgetPlacement({ enabled: opts.enabled ?? true, layoutLoaded: opts.layoutLoaded ?? true, layout, setLayout, capacity });
    return null;
  }
  render(<MultiplexContext.Provider value={ctx}><Probe /></MultiplexContext.Provider>);
  const emit = async (frame: Partial<WingmanWidgetFrame>) => {
    await act(async () => { for (const fn of listeners) fn({ revision: 1, appId: 'local.wingman.cpu', ...frame }); });
  };
  return { setLayout, emit, subscribed: () => listeners.size };
}

beforeEach(() => {
  resetPlacementClaimsForTests();
  reloadMarketplaceApps.mockClear();
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
});

describe('useWingmanWidgetPlacement', () => {
  it('places the widget at the requested size after reloading the registry', async () => {
    const { setLayout, emit } = mount();
    await emit({ kind: 'place', requestId: 'r1', size: '4x2' });
    expect(reloadMarketplaceApps).toHaveBeenCalledTimes(1);
    expect(setLayout).toHaveBeenCalledTimes(1);
    expect(setLayout.mock.calls[0][0].pages[0].widgets[0]).toMatchObject({ type: 'app:local.wingman.cpu', size: '4x2', col: 0, row: 0 });
  });

  it('acts once for a request id however many times it arrives', async () => {
    const { setLayout, emit } = mount();
    await emit({ kind: 'place', requestId: 'r1' });
    await emit({ kind: 'place', requestId: 'r1' });
    expect(setLayout).toHaveBeenCalledTimes(1);
  });

  it('lets a second window that mounts later see the first window claim', async () => {
    const first = mount();
    const second = mount();
    await first.emit({ kind: 'place', requestId: 'r2' });
    await second.emit({ kind: 'place', requestId: 'r2' });
    expect(first.setLayout.mock.calls.length + second.setLayout.mock.calls.length).toBe(1);
  });

  it('ignores frames that are not placement requests', async () => {
    const { setLayout, emit } = mount();
    await emit({ kind: 'created' });
    await emit({ kind: 'approval' });
    await emit({ kind: 'place' });
    expect(setLayout).not.toHaveBeenCalled();
  });

  it('does nothing when no dashboard is open', async () => {
    const { setLayout, emit, subscribed } = mount({ enabled: false });
    await emit({ kind: 'place', requestId: 'r3' });
    expect(subscribed()).toBe(0);
    expect(setLayout).not.toHaveBeenCalled();
  });

  it('skips a hidden window without claiming, so a visible one can act', async () => {
    const { setLayout, emit } = mount();
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    await emit({ kind: 'place', requestId: 'r4' });
    expect(setLayout).not.toHaveBeenCalled();
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    await emit({ kind: 'place', requestId: 'r4' });
    expect(setLayout).toHaveBeenCalledTimes(1);
  });

  it('does not place while the layout is still loading', async () => {
    const { setLayout, emit } = mount({ layoutLoaded: false });
    await emit({ kind: 'place', requestId: 'r5' });
    expect(setLayout).not.toHaveBeenCalled();
  });
});
