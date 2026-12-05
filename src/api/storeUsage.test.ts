import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PanelLayout } from '../panel/types';

const fetchPreferences = vi.fn();
const savePreferences = vi.fn();
const fetchPanelDevices = vi.fn();

vi.mock('./profiles', () => ({
  fetchPreferences: () => fetchPreferences(),
  savePreferences: (patch: unknown) => savePreferences(patch),
}));
vi.mock('./panel', () => ({
  fetchPanelDevices: () => fetchPanelDevices(),
  patchPanelDevice: vi.fn(),
}));
vi.mock('../panel/engine/panelSync', () => ({ broadcastLayoutChanged: vi.fn() }));
vi.mock('../widgets/marketplaceRegistry', () => ({ typeForMarketplace: (id: string) => `app:${id}` }));

import { removeAppEverywhere } from './storeUsage';

const layout: PanelLayout = {
  layoutSchemaVersion: 2,
  surface: 'desktop',
  pages: [{ id: 'p1', widgets: [{ id: 'w1', type: 'app:demo', size: '2x2', col: 0, row: 0 }] }],
} as PanelLayout;

describe('removeAppEverywhere', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    savePreferences.mockResolvedValue({});
    fetchPanelDevices.mockResolvedValue({ devices: [] });
  });

  it('sends the revision of the read it stripped the dashboard from', async () => {
    fetchPreferences.mockResolvedValue({ panel: { dashboardLayout: layout }, dashboardRevision: 9 });

    expect(await removeAppEverywhere('demo')).toBe(1);

    expect(savePreferences).toHaveBeenCalledTimes(1);
    expect(savePreferences.mock.calls[0][0]).toMatchObject({ dashboardBaseRevision: 9 });
  });
});
