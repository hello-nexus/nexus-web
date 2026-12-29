import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import type { ExtrasComponent } from '../../../hooks/useSensorExtras';
import { BATTERIES_PREVIEW } from './batteriesPreviewData';

const h = vi.hoisted(() => ({ batteries: [] as ExtrasComponent[], loaded: true, rules: [] as { enabled: boolean; low: number | null; sensor: { id: string } }[] }));

vi.mock('../../../hooks/useSensorExtras', () => {
  const empty = { batteries: [] };
  return { EMPTY_SENSOR_EXTRAS: empty, useSensorExtras: () => (h.loaded ? { batteries: h.batteries } : empty) };
});
vi.mock('../../../hooks/useUiSettings', () => ({
  useUnitPrefs: () => ({ numberFormat: 'system' }),
  useFeatureFlags: () => ({ diagnostics: true }),
}));
vi.mock('../../../hooks/useSensorAlerts', () => ({
  useSensorAlerts: () => ({ rules: h.rules }),
}));
vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string, params?: Record<string, unknown>) => (params ? `${key}:${JSON.stringify(params)}` : key) }),
}));

import { BatteriesWidget, visibleRows } from './BatteriesWidget';

// StableDigits draws each digit as a hidden sizer plus a glyph; the shown reading is the glyphs and the unit.
const shown = (row: HTMLElement) => Array.from(row.querySelectorAll('[data-skin-part="digit"] > span:last-child')).map(g => g.textContent).join('');

beforeEach(() => { h.batteries = []; h.loaded = true; h.rules = []; });

describe('BatteriesWidget', () => {
  it('marks a discharging row under the preset limit as low, and uses the device rule limit when one is set', () => {
    const device = (key: string, percent: number): ExtrasComponent => {
      const id = `battery/peripheral/${key}`;
      const parent = { id, name: key };
      return { id, name: key, sensors: [{ id: `${id}/level`, name: 'Charge Level', type: 'Level', value: percent, units: '%', formatted: `${percent}%`, parent }] };
    };
    h.batteries = [device('a', 12), device('b', 25)];
    const { rerender } = render(<BatteriesWidget />);
    const rows = () => screen.getAllByRole('listitem').map(r => r.getAttribute('data-low'));
    expect(rows()).toEqual(['true', null]);
    h.rules = [{ enabled: true, low: 30, sensor: { id: 'battery/peripheral/b/level' } }];
    rerender(<BatteriesWidget />);
    expect(rows()).toEqual(['true', 'true']);
  });

  it('shows nothing, not the empty state, before the first extras frame', () => {
    h.loaded = false;
    render(<BatteriesWidget />);
    expect(screen.queryByText('panel.batteries.empty')).toBeNull();
    expect(screen.queryByRole('listitem')).toBeNull();
  });

  it('shows the empty state when there are no battery devices', () => {
    render(<BatteriesWidget />);
    expect(screen.getByText('panel.batteries.empty')).toBeInTheDocument();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('renders one row per device with its name and percent', () => {
    h.batteries = BATTERIES_PREVIEW;
    render(<BatteriesWidget />);
    expect(screen.getAllByRole('listitem')).toHaveLength(BATTERIES_PREVIEW.length);
    expect(screen.getByText('Logitech G Pro X Superlight')).toBeInTheDocument();
    expect(shown(screen.getAllByRole('listitem')[0])).toBe('61');
  });

  it('marks a charging device and shows an asleep device with its last level and status, never 0%', () => {
    h.batteries = BATTERIES_PREVIEW;
    render(<BatteriesWidget />);
    expect(screen.getByText('monitoring.battery.value.charging')).toBeInTheDocument();
    expect(screen.getByText('monitoring.battery.value.asleep')).toBeInTheDocument();
    expect(shown(screen.getAllByRole('listitem')[3])).toBe('27');
  });

  it('shows a coarse level word instead of a percent and keeps the gauge fill at the nominal value', () => {
    const id = 'battery/peripheral/xbox-0a1b2c3d';
    const parent = { id, name: 'Xbox Wireless Controller' };
    h.batteries = [{
      id, name: 'Xbox Wireless Controller',
      sensors: [{ id: `${id}/level`, name: 'Level', type: 'Level', value: 70, units: '%', formatted: 'Medium', parent }],
    }];
    const { container } = render(<BatteriesWidget />);
    const row = screen.getByRole('listitem');
    expect(screen.getByText('monitoring.battery.value.medium')).toBeInTheDocument();
    expect(row.textContent).not.toContain('%');
    expect(shown(row)).toBe('');
    expect((container.querySelector('[data-skin-part="bar-fill"]') as HTMLElement).style.width).toBe('70%');
  });

  it('shows the service text of a coarse sensor with no percent and fills the bar from the value', () => {
    const id = 'battery/peripheral/xbox-0a1b2c3d';
    const parent = { id, name: 'Xbox Wireless Controller' };
    h.batteries = [{
      id, name: 'Xbox Wireless Controller',
      sensors: [{ id: `${id}/level`, name: 'Level', type: 'Level', value: 85, units: '%', formatted: 'Médio', coarse: true, parent }],
    }];
    const { container } = render(<BatteriesWidget />);
    const row = screen.getByRole('listitem');
    expect(screen.getByText('Médio')).toBeInTheDocument();
    expect(row.textContent).not.toContain('%');
    expect((container.querySelector('[data-skin-part="bar-fill"]') as HTMLElement).style.width).toBe('85%');
  });

  it('shows an exact reading on a controller id as a percent', () => {
    const id = 'battery/peripheral/xbox-0a1b2c3d';
    const parent = { id, name: 'Xbox Wireless Controller' };
    h.batteries = [{
      id, name: 'Xbox Wireless Controller',
      sensors: [{ id: `${id}/level`, name: 'Level', type: 'Level', value: 57, units: '%', formatted: '57%', parent }],
    }];
    render(<BatteriesWidget />);
    expect(shown(screen.getByRole('listitem'))).toBe('57');
  });

  it('swaps the last row that fits for a "+N more" line when devices do not fit', () => {
    let fire: ((height: number) => void) | null = null;
    const Original = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class {
      constructor(cb: ResizeObserverCallback) { fire = h => cb([{ contentRect: { height: h } } as ResizeObserverEntry], this as unknown as ResizeObserver); }
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    try {
      h.batteries = BATTERIES_PREVIEW;
      render(<BatteriesWidget />);
      expect(screen.getAllByRole('listitem')).toHaveLength(BATTERIES_PREVIEW.length);
      act(() => fire?.(130));
      expect(screen.getAllByRole('listitem')).toHaveLength(2);
      expect(screen.getByText(`panel.batteries.more:{"count":${BATTERIES_PREVIEW.length - 1}}`)).toBeInTheDocument();
    } finally {
      globalThis.ResizeObserver = Original;
    }
  });
});

describe('visibleRows', () => {
  it('shows every row that fits, else all but one plus the rest as a count', () => {
    expect(visibleRows([1, 2, 3], 3)).toEqual({ shown: [1, 2, 3], more: 0 });
    expect(visibleRows([1, 2, 3, 4, 5], 3)).toEqual({ shown: [1, 2], more: 3 });
    expect(visibleRows([1, 2], 1)).toEqual({ shown: [], more: 2 });
  });
  it('lays 4x2 out in compact rows with the state beside the name, and leaves 4x4 unchanged', () => {
    h.batteries = BATTERIES_PREVIEW;
    const widget = (size: string) => ({ id: 'w', type: 'batteries', size, col: 0, row: 0 }) as unknown as Parameters<typeof BatteriesWidget>[0]['widget'];
    const { rerender } = render(<BatteriesWidget widget={widget('4x2')} />);
    expect(screen.getByRole('list')).toHaveAttribute('data-compact', 'true');
    expect(screen.getByRole('list').style.getPropertyValue('--battery-row')).toBe('30px');
    const asleep = screen.getAllByRole('listitem').find(r => r.getAttribute('data-state') === 'asleep')!;
    expect(asleep.textContent).toContain('monitoring.battery.value.asleep');
    expect(shown(asleep)).toContain('27');
    rerender(<BatteriesWidget widget={widget('4x4')} />);
    expect(screen.getByRole('list')).toHaveAttribute('data-compact', 'false');
    expect(screen.getByRole('list').style.getPropertyValue('--battery-row')).toBe('60px');
  });
  it('keeps the large 4x2 layout for one device, and keeps a repeated name\'s number apart from the name in compact rows', () => {
    const widget = { id: 'w', type: 'batteries', size: '4x2', col: 0, row: 0 } as unknown as Parameters<typeof BatteriesWidget>[0]['widget'];
    h.batteries = BATTERIES_PREVIEW.slice(0, 1);
    const { rerender, container } = render(<BatteriesWidget widget={widget} />);
    expect(screen.getByRole('list')).toHaveAttribute('data-compact', 'false');
    const pad = (n: number) => ({ ...BATTERIES_PREVIEW[2], id: `battery/peripheral/xbox-${n}`, name: `Xbox Wireless Controller ${n}` });
    h.batteries = [pad(1), pad(2)];
    rerender(<BatteriesWidget widget={widget} />);
    expect(screen.getByRole('list')).toHaveAttribute('data-compact', 'true');
    const parts = Array.from(container.querySelectorAll('li:last-child [class*="number"]')).map(e => e.textContent);
    expect(parts).toContain('2');
    expect(screen.getAllByRole('listitem')[1].textContent).toContain('Xbox Wireless Controller');
  });
});
