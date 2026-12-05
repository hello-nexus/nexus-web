import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Boxes } from 'lucide-react';
import type { AppMetadata } from '../../../panel/widgets/types';
import type { PanelLayout, PanelWidget } from '../../../panel/types';
import type { UnifiedDevice } from '../../../hooks/useUnifiedDevices';
import type { PanelDeviceRecord } from '../../../api/panel';
import {
  DASHBOARD_TARGET_KEY, commitPlacement, planPlacement, placementTargets, type PlacementTarget,
} from './installPlacement';

const fetchPreferences = vi.fn();
const savePreferences = vi.fn();
const fetchPanelDevice = vi.fn();
const fetchPanelDevices = vi.fn();
const patchPanelDevice = vi.fn();
const allocatePanelDevice = vi.fn();
const broadcastLayoutChanged = vi.fn();
const ensureSimulatedPanelRecord = vi.fn();

vi.mock('../../../api/profiles', () => ({
  fetchPreferences: () => fetchPreferences(),
  savePreferences: (patch: unknown) => savePreferences(patch),
}));
vi.mock('../../../api/panel', () => ({
  fetchPanelDevice: (id: string) => fetchPanelDevice(id),
  fetchPanelDevices: () => fetchPanelDevices(),
  patchPanelDevice: (id: string, patch: unknown) => patchPanelDevice(id, patch),
  allocatePanelDevice: (...args: unknown[]) => allocatePanelDevice(...args),
}));
vi.mock('../../../lib/panelSimulation', async () => ({
  ...(await vi.importActual<typeof import('../../../lib/panelSimulation')>('../../../lib/panelSimulation')),
  ensureSimulatedPanelRecord: (id: string) => ensureSimulatedPanelRecord(id),
}));
vi.mock('../../../panel/engine/panelSync', () => ({
  broadcastLayoutChanged: () => broadcastLayoutChanged(),
}));


const TYPE = 'app:com.example.fish';

const meta: AppMetadata = {
  type: TYPE,
  i18nKey: 'Fish',
  icon: Boxes,
  sizes: ['2x2', '4x2', '2x4', '4x4', '2x2round'],
  defaultSize: '4x2',
  supportsImmersive: { portrait: true, landscape: true },
  singleInstance: true,
  hasConfig: true,
  touch: false,
};

function layoutOf(surface: PanelLayout['surface'], widgets: Omit<PanelWidget, 'id'>[]): PanelLayout {
  return {
    layoutSchemaVersion: 1,
    surface,
    pages: [{ id: 'p0', widgets: widgets.map((w, i) => ({ ...w, id: `w${i}` })) }],
  };
}

const dashboard: PlacementTarget = { key: DASHBOARD_TARGET_KEY, name: 'Apps dashboard', iconSrc: null, surface: 'desktop' };
const q60: PlacementTarget = { key: 'panel-q60', name: 'Q60', iconSrc: '/q60.svg', surface: 'q60' };
const y70: PlacementTarget = {
  key: 'panel-y70', name: 'Y70', iconSrc: '/y70.svg', surface: 'y70', screen: { width: 682, height: 2560 }, screenDpi: 337,
};

describe('planPlacement', () => {
  it('puts the dashboard widget in the first free spot inside the visible columns', () => {
    const layout = layoutOf('desktop', [
      { type: 'monitoring', size: '4x2', col: 0, row: 0 },
      { type: 'weather', size: '2x2', col: 4, row: 0 },
    ]);

    const plan = planPlacement(dashboard, { layout }, TYPE, meta, 6);

    expect(plan?.widget).toMatchObject({ type: TYPE, size: '4x2', col: 0, row: 2 });
    expect(plan?.layout.pages).toHaveLength(1);
  });

  it('grows a full dashboard downward rather than refusing', () => {
    const rows = Array.from({ length: 4 }, (_, r) => ({ type: 'clock', size: '4x2' as const, col: 0, row: r * 2 }));
    const plan = planPlacement(dashboard, { layout: layoutOf('desktop', rows) }, TYPE, meta, 4);

    expect(plan?.widget).toMatchObject({ col: 0, row: 8 });
  });

  it('replaces what a single-widget screen shows, at its one size, and names what it replaces', () => {
    const layout = layoutOf('q60', [{ type: 'clock', size: '2x4', col: 0, row: 0 }]);

    const plan = planPlacement(q60, { layout }, TYPE, meta, 6);

    expect(plan?.replaces).toBe('clock');
    expect(plan?.layout.pages[0].widgets).toEqual([expect.objectContaining({ type: TYPE, size: '2x4' })]);
  });

  it('uses the grid sizes an app declares on multi-widget screens, and each small screen\'s own size', () => {
    const gridOnly = { ...meta, defaultSize: '4x4' as const, gridSizes: ['4x4' as const] };
    const kraken: PlacementTarget = { key: 'stream-k', name: 'Kraken', iconSrc: null, surface: 'lcd-round' };
    const square: PlacementTarget = { key: 'stream-s', name: 'LCD', iconSrc: null, surface: 'lcd-square' };
    const empty = (surface: PanelLayout['surface']) => ({ layout: layoutOf(surface, []) });

    expect(planPlacement(dashboard, empty('desktop'), TYPE, gridOnly, 10)?.widget.size).toBe('4x4');
    expect(planPlacement(y70, empty('y70'), TYPE, gridOnly, 10)?.widget.size).toBe('4x4');
    expect(planPlacement(q60, empty('q60'), TYPE, gridOnly, 10)?.widget.size).toBe('2x4');
    expect(planPlacement(kraken, empty('lcd-round'), TYPE, gridOnly, 10)?.widget.size).toBe('2x2round');
    expect(planPlacement(square, empty('lcd-square'), TYPE, gridOnly, 10)?.widget.size).toBe('2x2');
  });

  it('offers nothing where the app already is', () => {
    const onQ60 = layoutOf('q60', [{ type: TYPE, size: '2x4', col: 0, row: 0 }]);
    const onY70 = layoutOf('y70', [{ type: TYPE, size: '4x2', col: 0, row: 0 }]);

    expect(planPlacement(q60, { layout: onQ60 }, TYPE, meta, 6)).toBeNull();
    expect(planPlacement(y70, { layout: onY70 }, TYPE, meta, 6)).toBeNull();
  });

  it('offers nothing on a surface the app does not list', () => {
    const plan = planPlacement(q60, { layout: layoutOf('q60', []) }, TYPE, { ...meta, surfaces: ['desktop', 'y70'] }, 6);

    expect(plan).toBeNull();
  });

  it('offers nothing on round glass to an app without the round tile', () => {
    const kraken: PlacementTarget = { key: 'stream-k', name: 'Kraken', iconSrc: null, surface: 'lcd-round' };
    const plan = planPlacement(kraken, { layout: layoutOf('lcd-round', []) }, TYPE, { ...meta, sizes: ['2x2', '4x2'] }, 6);

    expect(plan).toBeNull();
  });

  it('places into the grid of a Q-series set to small widgets, never past its one page', () => {
    const record = { id: 'rec-q', displayName: 'Q60', firstSeenAt: 0, lastSeenAt: 0, widgetSize: 'small', capabilities: { surface: 'q60' } } as PanelDeviceRecord;
    const q60Grid: PlacementTarget = { ...q60, screen: { width: 720, height: 1280 }, screenDpi: 240 };
    const open = layoutOf('monitor', [{ type: 'clock', size: '4x2', col: 0, row: 0 }]);

    const plan = planPlacement(q60Grid, { layout: open, record }, TYPE, meta, 6);

    expect(plan?.surface).toBe('monitor');
    expect(plan?.replaces).toBeUndefined();
    expect(plan?.layout.pages[0].widgets).toHaveLength(2);

    const full = layoutOf('monitor', [0, 2, 4].map(row => ({ type: 'clock', size: '4x2' as const, col: 0, row })));
    expect(planPlacement(q60Grid, { layout: full, record }, TYPE, { ...meta, singleInstance: false }, 6)).toBeNull();
  });

  it('places into the 2x8 grid of a Lian Li 8.8 set to large widgets, at a size that fits', () => {
    const record = {
      id: 'rec-88', displayName: '8.8', firstSeenAt: 0, lastSeenAt: 0, widgetSize: 'large',
      capabilities: { surface: 'monitor', family: 'lianli-screen88', dpi: 225, cssWidth: 480, cssHeight: 1920, dpr: 1 },
    } as PanelDeviceRecord;
    const screen88: PlacementTarget = { key: 'panel-88', name: '8.8', iconSrc: null, surface: 'monitor' };
    const open = layoutOf('monitor', []);
    const wide = { ...meta, singleInstance: false, sizes: ['2x2' as const, '4x2' as const, '4x4' as const], defaultSize: '4x2' as const };

    const plan = planPlacement(screen88, { layout: open, record }, TYPE, wide, 6);
    expect(plan?.widget.size).toBe('2x2');
    expect(plan?.capacity).toEqual({ gridCols: 2, pageRows: 8 });

    const fourWideOnly = { ...wide, sizes: ['4x2' as const, '4x4' as const] };
    expect(planPlacement(screen88, { layout: open, record }, TYPE, fourWideOnly, 6)).toBeNull();

    const full = layoutOf('monitor', [0, 2, 4, 6].map(row => ({ type: 'clock', size: '2x2' as const, col: 0, row })));
    expect(planPlacement(screen88, { layout: full, record }, TYPE, wide, 6)).toBeNull();

    const small = { ...record, widgetSize: 'small' } as PanelDeviceRecord;
    expect(planPlacement(screen88, { layout: open, record: small }, TYPE, wide, 6)?.capacity.gridCols).toBe(4);
  });

  it('places a landscape Lian Li 8.8 on large widgets at a size that fits the 8x2 grid', () => {
    const record = {
      id: 'rec-88l', displayName: '8.8', firstSeenAt: 0, lastSeenAt: 0, widgetSize: 'large',
      capabilities: { surface: 'monitor', family: 'lianli-screen88', dpi: 225, cssWidth: 1920, cssHeight: 480, dpr: 1 },
    } as PanelDeviceRecord;
    const screen88: PlacementTarget = { key: 'panel-88', name: '8.8', iconSrc: null, surface: 'monitor' };
    const tall = { ...meta, singleInstance: false, sizes: ['2x4' as const, '4x4' as const, '4x2' as const], defaultSize: '2x4' as const };

    const plan = planPlacement(screen88, { layout: layoutOf('monitor', []), record }, TYPE, tall, 6);
    expect(plan?.widget.size).toBe('4x2');
    expect(plan?.capacity).toEqual({ gridCols: 8, pageRows: 2 });
    expect(planPlacement(screen88, { layout: layoutOf('monitor', []), record }, TYPE, { ...tall, sizes: ['2x4' as const, '4x4' as const] }, 6)).toBeNull();
  });

  it('sizes a display panel by its widget size; a generic display stays on one page', () => {
    const record = {
      id: 'rec-d', displayName: 'Display', firstSeenAt: 0, lastSeenAt: 0, displayId: 'disp-1', widgetSize: 'small',
      capabilities: { surface: 'monitor', touch: false, cssWidth: 2560, cssHeight: 1440, dpr: 1, dpi: 110 },
    } as PanelDeviceRecord;
    const display: PlacementTarget = { key: 'display', name: 'Display', iconSrc: null, surface: 'monitor' };
    const wide = { ...meta, singleInstance: false };

    const rowsOf = (widgetSize: 'large' | 'midlarge' | 'small' | 'medium' | 'xsmall') =>
      planPlacement(display, { layout: layoutOf('monitor', []), record: { ...record, widgetSize } }, TYPE, wide, 6)!.capacity.pageRows;
    // 100% is the default grid, 75% and 50% add columns and rows; 150% and 200% (large) take fewer.
    expect(rowsOf('large')).toBeLessThan(rowsOf('midlarge'));
    expect(rowsOf('midlarge')).toBeLessThan(rowsOf('small'));
    expect(rowsOf('small')).toBeLessThan(rowsOf('medium'));
    expect(rowsOf('medium')).toBeLessThan(rowsOf('xsmall'));

    const coarse = planPlacement(display, { layout: layoutOf('monitor', []), record: { ...record, widgetSize: 'large' } }, TYPE, wide, 6);
    const { gridCols, pageRows } = coarse!.capacity;
    const cells = Array.from({ length: (gridCols / 2) * (pageRows / 2) }, (_, i) => ({
      type: 'clock', size: '2x2' as const, col: (i % (gridCols / 2)) * 2, row: Math.floor(i / (gridCols / 2)) * 2,
    }));
    const spilled = planPlacement(display, { layout: layoutOf('monitor', cells), record: { ...record, widgetSize: 'large' } }, TYPE, wide, 6);
    expect(spilled).toBeNull();

    // A curated device display (a family on its record) keeps its pages.
    const known = { ...record, widgetSize: 'large', capabilities: { ...record.capabilities, family: 'xeneon-edge', touch: true } } as PanelDeviceRecord;
    const knownCap = planPlacement({ ...display, family: 'xeneon-edge' }, { layout: layoutOf('monitor', []), record: known }, TYPE, wide, 6)!.capacity;
    const pagedCells = Array.from({ length: (knownCap.gridCols / 2) * (knownCap.pageRows / 2) }, (_, i) => ({
      type: 'clock', size: '2x2' as const, col: (i % (knownCap.gridCols / 2)) * 2, row: Math.floor(i / (knownCap.gridCols / 2)) * 2,
    }));
    const knownSpill = planPlacement({ ...display, family: 'xeneon-edge' }, { layout: layoutOf('monitor', pagedCells), record: known }, TYPE, wide, 6);
    expect(knownSpill?.layout.pages.length).toBeGreaterThan(1);
  });

  it('copies the source widget size and config onto a display, keeping the default size when it does not fit', () => {
    const record = {
      id: 'rec-c', displayName: 'Display', firstSeenAt: 0, lastSeenAt: 0, displayId: 'disp-1',
      capabilities: { surface: 'monitor', touch: false, cssWidth: 2560, cssHeight: 1440, dpr: 1, dpi: 110 },
    } as PanelDeviceRecord;
    const display: PlacementTarget = { key: 'display', name: 'Display', iconSrc: null, surface: 'monitor' };
    const wide = { ...meta, singleInstance: false };
    const empty = layoutOf('monitor', []);

    const copied = planPlacement(display, { layout: empty, record }, TYPE, wide, 6, { size: '4x4', config: { city: 'Oslo' } });
    expect(copied?.widget.size).toBe('4x4');
    expect(copied?.widget.config).toEqual({ city: 'Oslo' });

    const notAllowed = planPlacement(display, { layout: empty, record }, TYPE, { ...wide, sizes: ['2x2' as const], defaultSize: '2x2' as const }, 6, { size: '4x4' });
    expect(notAllowed?.widget.size).toBe('2x2');
  });

  it('shows the page a multi-widget panel lands it on', () => {
    const full = Array.from({ length: 8 }, (_, r) => ({ type: 'clock', size: '4x2' as const, col: 0, row: r * 2 }));

    const plan = planPlacement(y70, { layout: layoutOf('y70', full) }, TYPE, { ...meta, singleInstance: false }, 6);

    expect(plan?.page.id).not.toBe('p0');
    expect(plan?.layout.activePageId).toBe(plan?.page.id);
  });
});

describe('placementTargets', () => {
  const panel = (key: string, extra: Partial<UnifiedDevice> = {}, panelExtra: Record<string, unknown> = {}): UnifiedDevice => ({
    key,
    shortName: key.toUpperCase(),
    name: key,
    subtitle: '',
    category: 'display',
    iconSrc: `/${key}.svg`,
    connected: true,
    kind: 'panel',
    navigable: true,
    nexusControlEnabled: true,
    supportsNexusControl: false,
    experimental: false,
    panelDevice: {
      id: key, name: key, subtitle: '', status: 'online', statusLabel: '', connectionKind: 'attached-monitor',
      managementMode: 'managed', surfaceProfileKey: key, runtimeSurface: 'q60', iconSrc: `/${key}.svg`,
      capabilities: { layout: true, theme: true, displayControls: false, launchClose: false, pairing: false, presence: false, touch: false },
      ...panelExtra,
    },
    ...extra,
  } as UnifiedDevice);

  it('leads with the dashboard and keeps only panels whose layout can be edited', () => {
    const targets = placementTargets('Apps dashboard', [
      panel('q60', {}, { panelRecordId: 'rec-1' }),
      panel('fan', { kind: 'curated', panelDevice: undefined }),
      panel('mirror', {}, { capabilities: { layout: false } }),
      panel('off', { nexusControlEnabled: false }),
    ]);

    expect(targets.map(t => t.key)).toEqual([DASHBOARD_TARGET_KEY, 'q60']);
    expect(targets[1]).toMatchObject({ name: 'Q60', surface: 'q60', panelRecordId: 'rec-1', iconSrc: '/q60.svg' });
  });
});

describe('commitPlacement', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    savePreferences.mockResolvedValue({});
    patchPanelDevice.mockResolvedValue({});
  });

  it('writes the dashboard into the preferences and tells open layouts to re-read', async () => {
    fetchPreferences.mockResolvedValue({ panel: { dashboardLayout: layoutOf('desktop', []) } });

    expect(await commitPlacement(dashboard, TYPE, meta, 6)).toBe(true);

    const saved = savePreferences.mock.calls[0][0] as { panel: { dashboardLayout: PanelLayout } };
    expect(saved.panel.dashboardLayout.pages[0].widgets).toEqual([expect.objectContaining({ type: TYPE })]);
    expect(broadcastLayoutChanged).toHaveBeenCalled();
  });

  it('sends the revision of the read the plan was built on', async () => {
    fetchPreferences.mockResolvedValue({ panel: { dashboardLayout: layoutOf('desktop', []) }, dashboardRevision: 12 });

    expect(await commitPlacement(dashboard, TYPE, meta, 6)).toBe(true);

    expect(savePreferences.mock.calls[0][0]).toMatchObject({ dashboardBaseRevision: 12 });
  });

  it('writes nothing when the current layout cannot be read', async () => {
    fetchPreferences.mockResolvedValue(null);
    fetchPanelDevices.mockResolvedValue(null);

    expect(await commitPlacement(dashboard, TYPE, meta, 6)).toBe(false);
    expect(await commitPlacement(q60, TYPE, meta, 6)).toBe(false);
    expect(savePreferences).not.toHaveBeenCalled();
    expect(patchPanelDevice).not.toHaveBeenCalled();
    expect(allocatePanelDevice).not.toHaveBeenCalled();
  });

  it('writes to the record bound to the surface, skipping display-owned ones', async () => {
    const record = (id: string, extra: Partial<PanelDeviceRecord> = {}): PanelDeviceRecord => ({
      id, displayName: id, firstSeenAt: 0, lastSeenAt: 0, capabilities: { surface: 'q60' }, ...extra,
    } as PanelDeviceRecord);
    fetchPanelDevices.mockResolvedValue({ devices: [record('display-owned', { displayId: 'd1' }), record('rec-q60')] });

    expect(await commitPlacement(q60, TYPE, meta, 6)).toBe(true);

    expect(patchPanelDevice).toHaveBeenCalledWith('rec-q60', expect.objectContaining({ layout: expect.any(Object) }));
  });

  it('writes a simulator target only into the record that simulator owns, never a real one of the surface', async () => {
    const real = { id: 'real-q60', displayName: 'Q60', firstSeenAt: 0, lastSeenAt: 0, capabilities: { surface: 'q60' } };
    fetchPanelDevices.mockResolvedValue({ devices: [real] });
    ensureSimulatedPanelRecord.mockResolvedValue('sim-rec');
    fetchPanelDevice.mockResolvedValue({ id: 'sim-rec', displayName: 'sim', firstSeenAt: 0, lastSeenAt: 0 });
    const sim: PlacementTarget = { ...q60, key: 'sim-q60', simulatorId: 'q60' };

    expect(await commitPlacement(sim, TYPE, meta, 6)).toBe(true);

    expect(ensureSimulatedPanelRecord).toHaveBeenCalledWith('q60');
    expect(patchPanelDevice).toHaveBeenCalledTimes(1);
    expect(patchPanelDevice).toHaveBeenCalledWith('sim-rec', expect.anything());
    expect(allocatePanelDevice).not.toHaveBeenCalled();
  });

  it('writes nothing for a simulator whose record cannot be resolved', async () => {
    fetchPanelDevices.mockResolvedValue({ devices: [] });
    ensureSimulatedPanelRecord.mockResolvedValue(undefined);

    expect(await commitPlacement({ ...q60, simulatorId: 'q60' }, TYPE, meta, 6)).toBe(false);
    expect(patchPanelDevice).not.toHaveBeenCalled();
    expect(allocatePanelDevice).not.toHaveBeenCalled();
  });

  it('allocates a record for a surface that never connected', async () => {
    fetchPanelDevices.mockResolvedValue({ devices: [] });
    allocatePanelDevice.mockResolvedValue({ id: 'new-rec' });

    expect(await commitPlacement(q60, TYPE, meta, 6)).toBe(true);

    expect(allocatePanelDevice).toHaveBeenCalledWith({ surface: 'q60' }, 'q60 panel');
    expect(patchPanelDevice).toHaveBeenCalledWith('new-rec', expect.anything());
  });
});

describe('planPlacement on a Small Q-series record', () => {
  it('reads the record canvas as physical px, so the grid is four wide', () => {
    const record = {
      id: 'rec-q', displayName: 'Q60', firstSeenAt: 0, lastSeenAt: 0, widgetSize: 'small',
      capabilities: { surface: 'q60', cssWidth: 720, cssHeight: 1280, dpr: 1.5 },
    } as PanelDeviceRecord;
    const target: PlacementTarget = { key: 'panel-q60', name: 'Q60', iconSrc: null, surface: 'q60' };
    const layout: PanelLayout = { layoutSchemaVersion: 1, surface: 'monitor', pages: [{ id: 'p0', widgets: [] }] };

    const plan = planPlacement(target, { layout, record }, 'app:com.example.fish', {
      type: 'app:com.example.fish', i18nKey: 'Fish', icon: (() => null) as never, sizes: ['2x2', '4x2'], defaultSize: '4x2',
      supportsImmersive: { portrait: false, landscape: false }, singleInstance: false, hasConfig: false, touch: false,
    }, 6);

    expect(plan?.capacity.gridCols).toBe(4);
  });
});

describe('holdsWidget', () => {
  it('sees a type on any page', async () => {
    const { holdsWidget } = await import('./installPlacement');
    const layout = { layoutSchemaVersion: 1, surface: 'desktop', pages: [{ id: 'a', widgets: [] }, { id: 'b', widgets: [{ id: 'w', type: 'app:x', size: '2x2', col: 0, row: 0 }] }] } as never;
    expect(holdsWidget(layout, 'app:x')).toBe(true);
    expect(holdsWidget(layout, 'app:y')).toBe(false);
  });
});
