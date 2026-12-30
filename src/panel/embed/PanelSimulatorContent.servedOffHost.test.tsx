import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { panelServedOffHost, type PanelLayout, type PanelWidget } from '../types';
import type { SimulatorParentToChild } from './simulatorProtocol';

vi.mock('../../hooks/useMultiplexSocket', async importOriginal => ({
  ...await importOriginal<typeof import('../../hooks/useMultiplexSocket')>(),
  useMultiplex: () => null,
  useTopic: () => null,
  useTopicCallback: () => {},
}));

import { PanelSimulatorContent } from './PanelSimulatorContent';
import { UiSettingsProvider } from '../../hooks/useUiSettings';
import { buildPanelTheme } from '../theme/panelTheme';

const widget = (id: string, type: string, col: number): PanelWidget => ({ id, type, size: '2x2', col, row: 0, config: {} });

// A Q-series cooler in Grid size lays out as a monitor grid.
const LAYOUT: PanelLayout = {
  layoutSchemaVersion: 2,
  surface: 'monitor',
  activePageId: 'p0',
  pages: [{ id: 'p0', widgets: [widget('a', 'clock', 0), widget('b', 'clipboard', 2)] }],
};

function mountWith(servedOffHost: boolean | undefined) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })));
  vi.spyOn(window, 'parent', 'get').mockReturnValue({ postMessage: vi.fn() } as unknown as Window);
  render(
    <UiSettingsProvider serviceOnline={true} manageDom={false}>
      <PanelSimulatorContent />
    </UiSettingsProvider>,
  );
  const message: SimulatorParentToChild = {
    type: 'simulator/init',
    surface: 'monitor',
    servedOffHost,
    exactGrid: { columns: 4, rows: 4 },
    layout: LAYOUT,
    theme: buildPanelTheme(null, null),
    themeMode: 'dark',
    selectedWidgetId: null,
    screenOn: true,
    showPanel: true,
  };
  act(() => {
    window.dispatchEvent(new MessageEvent('message', { data: message, origin: window.location.origin }));
  });
}

const shown = (type: string) => document.querySelector(`[data-widget-type="${type}"]`) !== null;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('PanelSimulatorContent off-host glass', () => {
  it('previews the clipboard widget on a monitor grid this PC renders', () => {
    mountWith(undefined);
    expect(shown('clock')).toBe(true);
    expect(shown('clipboard')).toBe(true);
  });

  it('drops the clipboard widget from a Q-series cooler preview, as the cooler does', () => {
    mountWith(panelServedOffHost('q60', false));
    expect(shown('clock')).toBe(true);
    expect(shown('clipboard')).toBe(false);
  });
});
