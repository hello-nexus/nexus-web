import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PanelLayout } from './types';

// An empty mouse-edited display panel centers the tray's Add widget tile; it opens the catalog.

const fetchMock = vi.fn();
const patchMock = vi.fn();
const patchCapsMock = vi.fn();
const pingState = vi.hoisted(() => ({ platform: undefined as string | undefined }));

vi.mock('../api/panel', async importOriginal => ({
  ...await importOriginal<typeof import('../api/panel')>(),
  fetchPanelDeviceWithStatus: (...args: unknown[]) => fetchMock(...args),
  patchPanelDeviceWithStatus: (...args: unknown[]) => patchMock(...args),
  patchPanelDevice: (...args: unknown[]) => patchCapsMock(...args),
}));

vi.mock('../hooks/useMultiplexSocket', async importOriginal => ({
  ...await importOriginal<typeof import('../hooks/useMultiplexSocket')>(),
  useMultiplex: () => null,
  useTopic: () => null,
  useTopicCallback: () => {},
}));

vi.mock('../hooks/useServiceStatus', async importOriginal => ({
  ...await importOriginal<typeof import('../hooks/useServiceStatus')>(),
  useServiceStatus: () => ({ state: 'online', ping: pingState.platform ? { platform: pingState.platform } : null }),
}));

vi.mock('./engine/panelSync', () => ({
  broadcastLayoutChanged: vi.fn(),
  onLayoutChanged: () => () => {},
}));

import PanelApp from './PanelApp';
import { UiSettingsProvider } from '../hooks/useUiSettings';

const layout: PanelLayout = {
  layoutSchemaVersion: 2,
  surface: 'monitor',
  pages: [{ id: 'p0', widgets: [] }],
};

const recordWith = (extra: Record<string, unknown>) => ({
  id: 'disp-rec',
  displayName: 'DEL A0B8',
  firstSeenAt: 0,
  lastSeenAt: 0,
  displayId: 'disp1',
  backdrop: 'desktop',
  layout,
  capabilities: { surface: 'monitor', touch: false, orientation: 'Landscape', dpi: 94, cssWidth: 1920, cssHeight: 1200, dpr: 1 },
  ...extra,
});

function setViewport(width: number, height: number) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width });
  Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: height });
  Object.defineProperty(window, 'devicePixelRatio', { configurable: true, writable: true, value: 1 });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: height, width, height, toJSON: () => ({}),
  }));
}

async function mount(extra: Record<string, unknown>) {
  const record = recordWith(extra);
  fetchMock.mockResolvedValue({ found: true, record });
  patchMock.mockResolvedValue({ ok: true, record });
  render(
    <UiSettingsProvider serviceOnline={true} manageDom={false}>
      <PanelApp deviceId="disp-rec" />
    </UiSettingsProvider>,
  );
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1_000);
  });
}

beforeEach(() => {
  pingState.platform = undefined;
  fetchMock.mockReset();
  patchMock.mockReset();
  patchCapsMock.mockReset().mockResolvedValue(null);
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })));
  vi.useFakeTimers({ shouldAdvanceTime: true });
  setViewport(1920, 1200);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('PanelApp empty page add tile', () => {
  it('shows the large tray tile on an empty mouse-edited panel and opens the catalog', async () => {
    await mount({ clickThrough: false, alwaysOnTop: false });
    const tiles = screen.getAllByRole('button', { name: 'panel.actions.addWidget', hidden: true });
    const emptyTile = tiles.find(el => el.closest('[data-panel-hit="true"]'));
    expect(emptyTile).toBeDefined();
    expect(emptyTile!.className).toContain('tileLarge');
    expect(screen.queryByText('panel.addWidgets')).toBeNull();

    fireEvent.click(emptyTile!);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('keeps the tray tile at its regular size', async () => {
    await mount({ clickThrough: false, alwaysOnTop: false });
    const tiles = screen.getAllByRole('button', { name: 'panel.actions.addWidget', hidden: true });
    expect(tiles.filter(el => el.className.includes('tileLarge'))).toHaveLength(1);
    expect(tiles.length).toBeGreaterThan(1);
  });

  it('hides the large empty-page tile when widgets are locked', async () => {
    await mount({ clickThrough: false, alwaysOnTop: false, widgetsLocked: true });
    const tiles = screen.queryAllByRole('button', { name: 'panel.actions.addWidget', hidden: true });
    expect(tiles.length).toBeGreaterThan(0);
    expect(tiles.filter(el => el.className.includes('tileLarge'))).toHaveLength(0);
  });
});
