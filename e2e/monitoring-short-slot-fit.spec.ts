// Monitoring Bar and Battery gauges in slots shorter than their natural stack
// (the 2x2 Hero cells and the stacked split on a 480x480 cooler LCD). The slot
// clips its overflow, so a stack that does not fit loses the top of its track;
// only a real layout engine can see that, hence a browser spec.

import { test, expect, type Page } from '@playwright/test';

test.use({ viewport: { width: 480, height: 480 }, deviceScaleFactor: 1 });

const WIDGET_ID = 'w-monitoring-short';

const THEME = {
  appThemeMode: 'system',
  appResolvedThemeMode: '',
  themeSyncWithDesktop: true,
  themeMode: 'dark',
  appAccentColor: '#7dd3fc',
  accentSyncWithDesktop: true,
  accentColor: '',
  backgroundColor: '',
  backgroundColorLight: '',
  backgroundMode: 'solid',
  backgroundModeBefore: 'solid',
  backgroundEffect: 'plasma',
  backgroundTemplate: 0,
  backgroundTemplates: {},
  backgroundOpacity: 1,
  backdrop: 'theme',
  backgroundEffectState: { speed: 0, intensity: 1, hue: 0, colorize: 0, saturation: 1, contrast: 1, params: {} },
  backgroundMediaId: null,
  backgroundMediaType: null,
  backgroundMediaAlpha: false,
  backgroundSlideshow: false,
  backgroundSlideshowInterval: 30,
  backgroundSlideshowShuffle: false,
  backgroundSlideshowFinishVideos: true,
  backgroundMediaOrder: [],
  backgroundFrost: 100,
  immersiveBackdrop: true,
  widgetOpacity: 1,
  widgetLabels: true,
  fitToSpace: false,
  widgetPadding: 50,
  textColorMode: 'adaptive',
  textColor: '',
  font: null,
  skin: null,
  skinOverrides: {},
  gaugeGradient: [{ at: 0.28, color: '#7a0aa8' }, { at: 0.55, color: '#ff0a9c' }, { at: 0.85, color: '#00ff12' }],
};

const sensor = (id: string, name: string, type: string, value: number, units: string) => ({
  id, name, type, value, units, formatted: `${value} ${units}`, parent: { id: 'aio', name: 'AIO' },
});
const EXTRAS = {
  coolers: [{
    id: 'aio',
    name: 'AIO',
    sensors: [
      sensor('aio-pump', 'Pump', 'Fan', 3270, 'RPM'),
      sensor('aio-coolant', 'Coolant', 'Temperature', 35.3, '°C'),
      sensor('aio-connector', 'Connector', 'Temperature', 26.8, '°C'),
    ],
  }],
};

// The 2x2 Hero (one slot over two) with a captioned design in the bottom cells.
function heroConfig(bottomDesign: string) {
  return {
    slotCount: 3,
    slotHero: true,
    slot0_device: 'cooler', slot0_sensor: 'aio-pump', slot0_design: 'segments', slot0_labelMode: 'hide',
    slot0_scale: 'fixed', slot0_min: 0, slot0_max: 3600, slot0_valueColor: true,
    slot1_device: 'cooler', slot1_sensor: 'aio-coolant', slot1_design: bottomDesign, slot1_valueColor: true,
    slot2_device: 'cooler', slot2_sensor: 'aio-connector', slot2_design: bottomDesign, slot2_valueColor: true,
  };
}

function splitRowsConfig(design: string) {
  return {
    slotCount: 2,
    slotSplit: 'rows',
    slot0_device: 'cooler', slot0_sensor: 'aio-coolant', slot0_design: design,
    slot1_device: 'cooler', slot1_sensor: 'aio-connector', slot1_design: design,
  };
}

async function renderOnSquareLcd(page: Page, config: Record<string, unknown>, slots: number) {
  await page.addInitScript(() => {
    if ('serviceWorker' in navigator) {
      Object.defineProperty(navigator, 'serviceWorker', { configurable: true, get: () => undefined });
    }
  });
  // Every socket is answered here, so nothing leaves the page; the sensor topic is fed.
  await page.routeWebSocket(/.*/, ws => {
    ws.onMessage(raw => {
      try {
        const msg = JSON.parse(String(raw)) as { sub?: string[] };
        if (msg.sub?.includes('extras')) ws.send(JSON.stringify({ t: 'extras', d: EXTRAS }));
      } catch { /* not a multiplex frame */ }
    });
  });
  await page.route('**/sw.js', route => route.fulfill({ status: 404, body: '' }));
  await page.route('**/ping', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ service: 'nexus', version: 'test', initialized: true, platform: 'macos' }),
  }));
  await page.goto('/panel?simulator=1');
  await page.evaluate(msg => window.postMessage(msg, window.location.origin), {
    type: 'simulator/init',
    surface: 'lcd-square',
    dpi: 210,
    deviceTouch: false,
    layout: {
      layoutSchemaVersion: 2,
      surface: 'lcd-square',
      pages: [{ id: 'p1', widgets: [{ id: WIDGET_ID, type: 'monitoring', size: '2x2', col: 0, row: 0, config }] }],
    },
    theme: THEME,
    themeMode: 'dark',
    selectedWidgetId: null,
    screenOn: true,
    showPanel: true,
  });
  await expect(page.locator('[data-monitoring-slot-index]')).toHaveCount(slots, { timeout: 15_000 });
  // The readings arrive over the mocked socket; the captions prove they landed.
  await expect(page.getByText('Connector', { exact: true })).toBeVisible();
}

// How far, in layout px, any box inside each slot reaches past the slot's edges.
function slotOverflow(page: Page) {
  return page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>('[data-monitoring-slot-index]')).map(slot => {
    const box = slot.getBoundingClientRect();
    // The panel is transform-scaled onto the display; divide it back out.
    const scale = box.height / slot.clientHeight;
    let top = 0;
    let bottom = 0;
    for (const el of Array.from(slot.querySelectorAll('*'))) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      top = Math.max(top, (box.top - r.top) / scale);
      bottom = Math.max(bottom, (r.bottom - box.bottom) / scale);
    }
    return { slot: slot.dataset.monitoringSlotIndex, height: slot.clientHeight, top: Math.round(top * 10) / 10, bottom: Math.round(bottom * 10) / 10 };
  }));
}

test.describe('Monitoring gauges fit short slots on a square cooler LCD', () => {
  for (const design of ['bar', 'battery']) {
    test(`2x2 Hero bottom cells keep the whole ${design} inside the slot`, async ({ page }) => {
      await renderOnSquareLcd(page, heroConfig(design), 3);
      const overflow = await slotOverflow(page);
      expect(overflow[1].height, 'the bottom cells are shorter than the gauge stack').toBeLessThan(80);
      for (const slot of overflow) {
        expect(slot.top, `slot ${slot.slot} clips at the top`).toBeLessThanOrEqual(0.5);
        expect(slot.bottom, `slot ${slot.slot} clips at the bottom`).toBeLessThanOrEqual(0.5);
      }
    });

    test(`stacked split keeps the whole ${design} inside the slot`, async ({ page }) => {
      await renderOnSquareLcd(page, splitRowsConfig(design), 2);
      for (const slot of await slotOverflow(page)) {
        expect(slot.top, `slot ${slot.slot} clips at the top`).toBeLessThanOrEqual(0.5);
        expect(slot.bottom, `slot ${slot.slot} clips at the bottom`).toBeLessThanOrEqual(0.5);
      }
    });
  }
});
