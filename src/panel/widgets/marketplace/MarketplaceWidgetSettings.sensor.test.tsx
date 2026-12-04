// A `sensor` setting is a picker over the readings the app is granted, narrowed by the field's filter.

import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, cleanup, screen, fireEvent, act } from '@testing-library/react';

const patch = vi.fn(() => Promise.resolve());
vi.mock('../../../widgets/settingsBridge', () => ({
  WidgetSettingsBridge: class {
    static for() { return new this(); }
    load() { return Promise.resolve({}); }
    get() { return {}; }
    retain() { return () => {}; }
    onChange() { return () => {}; }
    patch = patch;
  },
}));

const frame = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('../../../lib/monitoringStore', () => ({
  getMonitoringFrame: () => frame.current,
  subscribe: () => {},
  unsubscribe: () => {},
}));

import { MarketplaceWidgetSettings } from './MarketplaceWidgetSettings';
import { _resetMarketplaceRegistryForTests, _seedMarketplaceRegistryForTests } from '../../../widgets/marketplaceRegistry';
import type { AppInstalledListing } from '../../../widgets/types';
import type { PanelWidget } from '../../types';

const widget = { id: 'w1', type: 'app:com.example.s', size: '2x2', config: {} } as unknown as PanelWidget;
const s = (id: string, name: string) => ({ id, name, type: 'Temperature', value: 1, units: 'C', formatted: '1 C', parent: { id: 'p', name: 'p' } });

function seed(grants: string[], setting: Record<string, unknown>) {
  _seedMarketplaceRegistryForTests([{
    id: 'com.example.s', name: 'S', version: '1.0.0', surfaces: ['dashboard'], runtime: 'sdk',
    capabilities: { 'sensors.read': grants }, source: 'user', iconUrl: null,
    settings: [{ key: 'sensor', type: 'sensor', label: 'Sensor', ...setting }],
  } as unknown as AppInstalledListing]);
}

beforeEach(() => {
  frame.current = {
    cpu: { id: '/cpu', name: 'CPU', sensors: [s('/cpu/0/temp/0', 'CPU Package'), s('/cpu/0/load/0', 'CPU Total')] },
    gpu: [{ id: '/gpu/0', name: 'GPU', sensors: [s('/gpu/0/temp/0', 'GPU Core')] }],
    memory: null, storage: null, motherboard: null, processes: null, network: null,
  };
});
afterEach(() => { cleanup(); patch.mockClear(); _resetMarketplaceRegistryForTests(); });

const optionTexts = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Sensor' }));
  return screen.getAllByRole('option').map((o) => o.textContent);
};

describe('sensor setting picker', () => {
  it('offers only readings the app is granted and the filter allows, keeping the stored id string', async () => {
    seed(['cpu.*', 'gpu.*'], { filter: '*.temp.*', default: 'cpu.0.temp.0' });
    render(<MarketplaceWidgetSettings widget={widget} />);
    await act(async () => {});
    const texts = optionTexts().join('|');
    expect(texts).toContain('CPU Package (cpu.0.temp.0)');
    expect(texts).toContain('GPU Core (gpu.0.temp.0)');
    expect(texts).not.toContain('CPU Total');
  });

  it('excludes families the app has no grant for', async () => {
    seed(['cpu.*'], {});
    render(<MarketplaceWidgetSettings widget={widget} />);
    await act(async () => {});
    const texts = optionTexts().join('|');
    expect(texts).not.toContain('GPU Core');
    expect(texts).toContain('CPU Total');
  });

  it('keeps a stored glob selectable and writes the chosen id', async () => {
    vi.useFakeTimers();
    seed(['cpu.*'], { default: 'cpu.*.temp.*' });
    render(<MarketplaceWidgetSettings widget={widget} />);
    await act(async () => {});
    expect(optionTexts()).toContain('cpu.*.temp.*');
    fireEvent.click(screen.getAllByRole('option').find((o) => o.textContent?.includes('CPU Total'))!);
    await act(async () => { vi.advanceTimersByTime(300); });
    expect(patch).toHaveBeenCalledWith({ set: { sensor: 'cpu.0.load.0' } });
    vi.useRealTimers();
  });

  it('shows the empty message when no grant matches', async () => {
    seed([], {});
    render(<MarketplaceWidgetSettings widget={widget} />);
    await act(async () => {});
    expect(screen.queryByText('marketplace.settings.noSensors')).not.toBeNull();
  });
});
