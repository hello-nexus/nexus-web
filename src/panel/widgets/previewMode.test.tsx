// Registry-wide preview-mode guard. Every built-in widget must render a
// populated tile under PanelPreviewProvider with ZERO I/O: no fetch, no
// WebSocket, no Worker, no blob URLs, no multiplex subscribe, no <iframe>.
// Renders without the catalog's ErrorBoundary so a broken preview fails loudly
// instead of becoming a silent error tile. The content table doubles as the
// fixture-sync gate: when a widget's UI changes, its preview fixture and this
// table must be re-verified.
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_REGISTRY, pickerSizeFor } from './registry';
import { PanelPreviewProvider } from './common/PanelPreviewContext';
import { MultiplexContext, type MultiplexContextValue } from '../../hooks/useMultiplexSocket';
import type { PanelWidget, PanelWidgetSize } from '../types';

vi.mock('../../lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

// The real client fails closed in jsdom (remote-origin guard) before reaching
// window.fetch, so spy at the service-client seam - every widget REST/blob
// call funnels through these helpers.
const serviceCallSpy = vi.hoisted(() => vi.fn(() => Promise.resolve(null)));
vi.mock('../../api/service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/service')>();
  return {
    ...actual,
    fetchService: serviceCallSpy,
    postService: serviceCallSpy,
    putService: serviceCallSpy,
    deleteService: serviceCallSpy,
    patchService: serviceCallSpy,
    postServiceForm: serviceCallSpy,
    fetchServiceBlob: serviceCallSpy,
    pingService: serviceCallSpy,
  };
});

vi.mock('../../hooks/useUiSettings', () => ({
  useUiSettings: () => ({
    settings: { widgetAdvancedMode: true, preferredCpuTempSensorId: '', preferredGpuTempSensorId: '' },
    update: vi.fn(),
    reload: vi.fn(),
  }),
  useTempSensorPrefs: () => ({ cpuId: '', gpuId: '' }),
  usePreferredGpuId: () => '',
  useUnitPrefs: () => ({ monitoringTempUnit: 'c', timeFormat: 'system', numberFormat: 'system' }),
  useFeatureFlags: () => ({ lighting: true, cooling: true, monitoring: true, diagnostics: true }),
}));

const fetchSpy = vi.fn(() => Promise.resolve(new Response('{}')));
const webSocketSpy = vi.fn();
const workerSpy = vi.fn();
const createObjectUrlSpy = vi.fn(() => 'blob:preview-test');
const subscribeSpy = vi.fn();

class WebSocketStub {
  constructor(...args: unknown[]) { webSocketSpy(...args); }
  addEventListener() {}
  close() {}
  send() {}
}
class WorkerStub {
  constructor(...args: unknown[]) { workerSpy(...args); }
  addEventListener() {}
  postMessage() {}
  terminate() {}
}

const multiplexStub: MultiplexContextValue = {
  subscribe: subscribeSpy,
  unsubscribe: vi.fn(),
  connected: true,
  transport: 'lan',
  remoteDisabled: false,
} as unknown as MultiplexContextValue;

// Expected fixture content per widget, asserted at the picker size. Keyed by
// load-bearing fixture fields - fails when a widget's UI stops rendering them.
const PREVIEW_CONTENT: Record<string, string[]> = {
  steam: ['Nova', 'Star Voyager', 'Driftline'],
  // A default calendar is the date card: its month line carries the year.
  calendar: [String(new Date().getFullYear())],
  // The fixture's undated and due-today reminders lead Today; the preview clock is pinned to mid-afternoon.
  reminders: ['Call the dentist', 'Pick up the parcel'],
  obs: ['Gameplay'],
  media: ['Midnight Drive', 'The Wavelengths'],
  // The condition label comes from the fixture's weather code through the
  // shared key table, so the mocked t() surfaces the key, not the fixture's
  // own English `condition` string.
  weather: ['panel.widget.weather.cond.partlyCloudy', 'San Francisco', 'panel.widget.weather.hiLo'],
  stocks: ['Dow Jones', 'NASDAQ', 'AAPL', '52,637'],
  screentime: ['Figma', 'Chrome'],
  displays: ['Built-in Display', 'Studio Monitor', '#1', '#2'],
  cooling: ['cooling.mode.balanced'],
  'smart-lights': ['smartLights.onlineOfTotal'],
  // deck: icon-only keys with no text; deckPreviewData.test.ts pins the fixture.
  twitch: ['nova_streams', 'pixel_kat', 'that last round was clean'],
  // The mocked t() returns keys, so each 4x2 block's domain name surfaces as
  // its raw 'diagnostics.kind.*' key.
  diagnostics: ['diagnostics.tab.thermals', 'diagnostics.status.ok'],
  // The mocked t() returns keys, so the fixture's machineName surfaces as the
  // idle 'transfer.sendTo' status line rather than 'Nexus-PC' itself.
  transfer: ['transfer.photo', 'transfer.clipboard', 'transfer.sendTo'],
  // Static tiles - no fixture at all, so assert on the keys they always show.
  // Title keys go in EXACT_PREVIEW_CONTENT: they are prefixes of the play key,
  // so a substring match on them would pass with the title element deleted.
  snake: ['panel.widget.snake.play'],
  blocks: ['panel.widget.blocks.play'],
  // The mocked t() returns keys; the tile always carries its name for assistive tech.
  build: ['panel.widget.build'],
  batteries: ['Logitech G Pro X Superlight', 'Logitech G915', 'monitoring.battery.value.asleep'],
  processes: ['chrome', 'Nexus', '12.4%', '8.2%', '2.7 GB'],
  // The mocked t() returns keys, so image and file rows surface their format keys. The picker tile holds only its first few rows, so only the leading fixture items show.
  clipboard: ['npm run build && npm test', 'panel.widget.clipboard.imageSize', 'panel.widget.clipboard.filesMore'],
};

// Same contract as PREVIEW_CONTENT, matched whole-string - for text that is a
// prefix of other text the same tile renders.
const EXACT_PREVIEW_CONTENT: Record<string, string[]> = {
  snake: ['panel.widget.snake'],
  blocks: ['panel.widget.blocks'],
};

function panelWidget(type: string, size: PanelWidgetSize): PanelWidget {
  return { id: `preview-${type}-${size}`, type, size, col: 0, row: 0 };
}

function renderPreview(type: string, size: PanelWidgetSize) {
  const def = APP_REGISTRY[type];
  const Comp = def.Preview ?? def.Widget;
  return render(
    <MultiplexContext.Provider value={multiplexStub}>
      <PanelPreviewProvider value={true}>
        <Comp widget={panelWidget(type, size)} />
      </PanelPreviewProvider>
    </MultiplexContext.Provider>,
  );
}

describe('widget preview mode', () => {
  const realCreateObjectUrl = URL.createObjectURL;

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchSpy);
    vi.stubGlobal('WebSocket', WebSocketStub);
    vi.stubGlobal('Worker', WorkerStub);
    // Direct assignment - vi.unstubAllGlobals() doesn't cover it, restore below.
    URL.createObjectURL = createObjectUrlSpy as typeof URL.createObjectURL;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    URL.createObjectURL = realCreateObjectUrl;
    serviceCallSpy.mockClear();
    fetchSpy.mockClear();
    webSocketSpy.mockClear();
    workerSpy.mockClear();
    createObjectUrlSpy.mockClear();
    subscribeSpy.mockClear();
  });

  for (const [type, def] of Object.entries(APP_REGISTRY)) {
    const pickerSize = pickerSizeFor(def.meta);
    const sizes = new Set<PanelWidgetSize>([pickerSize]);
    // The catalog's browse-size preference renders 2x2-capable tiles at 2x2 -
    // the compact branch must render from the same fixture.
    if (def.meta.sizes.includes('2x2')) sizes.add('2x2');

    for (const size of sizes) {
      it(`${type} @ ${size} renders with zero I/O`, async () => {
        const { container, unmount } = renderPreview(type, size);

        // Flush microtasks so any (incorrectly) ungated async path fires.
        await Promise.resolve();
        await Promise.resolve();

        expect(serviceCallSpy).not.toHaveBeenCalled();
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(webSocketSpy).not.toHaveBeenCalled();
        expect(workerSpy).not.toHaveBeenCalled();
        expect(createObjectUrlSpy).not.toHaveBeenCalled();
        expect(subscribeSpy).not.toHaveBeenCalled();
        expect(container.querySelector('iframe')).toBeNull();

        // No external image sources - previews must be self-contained.
        for (const img of Array.from(container.querySelectorAll('img'))) {
          const src = img.getAttribute('src') ?? '';
          expect(src.startsWith('data:') || src === '').toBe(true);
        }

        unmount();
      });
    }

    const expected = PREVIEW_CONTENT[type];
    const expectedExact = EXACT_PREVIEW_CONTENT[type];
    if (expected || expectedExact) {
      it(`${type} preview shows fixture content`, () => {
        renderPreview(type, pickerSize);
        for (const text of expected ?? []) {
          expect(screen.getAllByText(text, { exact: false }).length).toBeGreaterThan(0);
        }
        for (const text of expectedExact ?? []) {
          expect(screen.getAllByText(text, { exact: true }).length).toBeGreaterThan(0);
        }
      });
    }
  }

  it('gallery preview renders an inline data-URI cover', () => {
    const { container } = renderPreview('gallery', pickerSizeFor(APP_REGISTRY.gallery.meta));
    const img = container.querySelector('img');
    expect(img?.getAttribute('src')?.startsWith('data:image/svg+xml')).toBe(true);
  });

  for (const type of ['media']) {
    it(`${type} preview renders an inline data-URI thumbnail`, () => {
      const { container } = renderPreview(type, pickerSizeFor(APP_REGISTRY[type].meta));
      const img = container.querySelector('img');
      expect(img?.getAttribute('src')?.startsWith('data:image/svg+xml')).toBe(true);
    });
  }
});

describe('lighting preview tiles', () => {
  it.each(['2x2', '4x2', '4x4'] as const)('renders distinct gradient tiles plus a trailing open tile at %s', size => {
    const { container } = renderPreview('lighting', size);
    const grid = container.querySelector('[data-cols]') as HTMLElement;
    const cells = Array.from(grid.children) as HTMLElement[];
    expect(cells.length).toBe(Number(grid.dataset.cols) * Number(grid.dataset.rows));
    const tiles = cells.slice(0, -1).map(c => (c.firstElementChild as HTMLElement).style.backgroundImage);
    expect(tiles.every(b => b.startsWith('linear-gradient('))).toBe(true);
    expect(new Set(tiles).size).toBe(tiles.length);
    expect(cells[cells.length - 1].querySelector('button')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
  });
});

// The panel keeps a widget mounted through drag and edit, so a size change must
// render exactly what a fresh mount at the new size renders.
describe('widget size change without a remount', () => {
  const t0 = new Date('2026-09-24T12:00:00Z');
  const normalize = (html: string) => html.replace(/«[^»]*»|:r[0-9a-z]+:/g, 'ID');
  const tree = (type: string, size: PanelWidgetSize, preview: boolean) => {
    const Comp = APP_REGISTRY[type].Widget;
    return (
      <MultiplexContext.Provider value={multiplexStub}>
        <PanelPreviewProvider value={preview}>
          <Comp widget={{ id: `resize-${type}`, type, size, col: 0, row: 0 }} />
        </PanelPreviewProvider>
      </MultiplexContext.Provider>
    );
  };
  const settle = () => act(async () => {
    vi.advanceTimersByTime(60);
    await Promise.resolve();
    await Promise.resolve();
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'Date', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
    vi.spyOn(Math, 'random').mockReturnValue(0.42);
    vi.stubGlobal('fetch', fetchSpy);
    vi.stubGlobal('WebSocket', WebSocketStub);
    vi.stubGlobal('Worker', WorkerStub);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  for (const preview of [true, false]) {
    for (const [type, def] of Object.entries(APP_REGISTRY)) {
      for (const from of def.meta.sizes) {
        for (const to of def.meta.sizes) {
          if (from === to) continue;
          it(`${type} ${preview ? 'preview' : 'live'} ${from} -> ${to}`, async () => {
            vi.setSystemTime(t0);
            const resized = render(tree(type, from, preview));
            await settle();
            resized.rerender(tree(type, to, preview));
            await settle();
            const updated = normalize(resized.container.innerHTML);
            resized.unmount();

            vi.setSystemTime(t0);
            const fresh = render(tree(type, to, preview));
            await settle();
            await settle();
            expect(updated).toBe(normalize(fresh.container.innerHTML));
            fresh.unmount();
          });
        }
      }
    }
  }
});
