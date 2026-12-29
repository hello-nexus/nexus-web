// Monitoring Bar and Battery gauges in slots shorter than their natural stack:
// the 2x2 Hero cells and the stacked split on the square and round cooler
// LCDs, with and without Scale numbers to fit. The slot clips its overflow,
// so a stack that does not fit loses the top of its graphic; only a real
// layout engine can see that, hence a browser spec.

import { test, expect, type Page } from '@playwright/test';

const WIDGET_ID = 'w-monitoring-short';
// The cooler LCDs' pixel size and density (simulatedScreenCatalog).
const LCD_PX = 480;
const LCD_DPI = 210;
test.use({ viewport: { width: LCD_PX, height: LCD_PX }, deviceScaleFactor: 1 });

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

type Lcd = { surface: 'lcd-square' | 'lcd-round'; size: '2x2' | '2x2round' };
const SQUARE: Lcd = { surface: 'lcd-square', size: '2x2' };
const ROUND: Lcd = { surface: 'lcd-round', size: '2x2round' };

async function renderOnLcd(page: Page, lcd: Lcd, config: Record<string, unknown>, slots: number) {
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
    surface: lcd.surface,
    dpi: LCD_DPI,
    deviceTouch: false,
    layout: {
      layoutSchemaVersion: 2,
      surface: lcd.surface,
      pages: [{ id: 'p1', widgets: [{ id: WIDGET_ID, type: 'monitoring', size: lcd.size, col: 0, row: 0, config }] }],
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
  // Scale numbers to fit re-measures once the web fonts land.
  await expect.poll(() => page.evaluate(() => document.fonts.status)).toBe('loaded');
}

// How far, in layout px, any box inside each slot reaches past the slot's edges,
// and how much taller the gauge graphic is than the row it sits in.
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
    // The track or battery shell taller than its flex row is already pushed against the slot edge.
    const graphic = slot.querySelector('[data-skin-part="track"]') ?? slot.querySelector('[data-skin-part="bar-fill"]')?.parentElement;
    const row = graphic?.parentElement;
    const squeeze = graphic && row ? (graphic.getBoundingClientRect().height - row.getBoundingClientRect().height) / scale : 0;
    const round = (n: number) => Math.round(n * 10) / 10;
    return { slot: slot.dataset.monitoringSlotIndex, height: slot.clientHeight, top: round(top), bottom: round(bottom), squeeze: round(squeeze) };
  }));
}

function expectInside(overflow: Awaited<ReturnType<typeof slotOverflow>>) {
  for (const slot of overflow) {
    expect(slot.top, `slot ${slot.slot} clips at the top`).toBeLessThanOrEqual(0.5);
    expect(slot.bottom, `slot ${slot.slot} clips at the bottom`).toBeLessThanOrEqual(0.5);
    expect(slot.squeeze, `slot ${slot.slot} squeezes its graphic out of its row`).toBeLessThanOrEqual(0.5);
  }
}

test.describe('Monitoring gauges fit short slots on cooler LCDs', () => {
  for (const design of ['bar', 'battery']) {
    for (const adaptiveNumbers of [false, true]) {
      const fit = adaptiveNumbers ? 'scaled to fit' : 'design size';
      const extra = { adaptiveNumbers };

      test(`square 2x2 Hero bottom cells keep the whole ${design} inside the slot (${fit})`, async ({ page }) => {
        await renderOnLcd(page, SQUARE, { ...heroConfig(design), ...extra }, 3);
        await expect(async () => {
          const overflow = await slotOverflow(page);
          expect(overflow[1].height, 'the bottom cells are shorter than the gauge stack').toBeLessThan(80);
          expectInside(overflow);
        }).toPass({ timeout: 5_000 });
      });

      test(`round 2x2 Hero bottom cells keep the whole ${design} inside the slot (${fit})`, async ({ page }) => {
        await renderOnLcd(page, ROUND, { ...heroConfig(design), ...extra }, 3);
        await expect(async () => expectInside(await slotOverflow(page))).toPass({ timeout: 5_000 });
      });

      test(`square stacked split keeps the whole ${design} inside the slot (${fit})`, async ({ page }) => {
        await renderOnLcd(page, SQUARE, { ...splitRowsConfig(design), ...extra }, 2);
        await expect(async () => expectInside(await slotOverflow(page))).toPass({ timeout: 5_000 });
      });
    }
  }
});
