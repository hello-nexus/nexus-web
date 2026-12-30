// The immersive Weather conditions cell (hero over the hourly strip) on the
// LMK100's 8x3 grid, a cell shorter than the full stack. The cell clips its
// overflow, so only a real layout engine sees the hourly temperatures fall
// off its bottom edge, hence a browser spec.

import { test, expect, type Page } from '@playwright/test';

const DEVICE_ID = 'weather-short-cell-spec';
const WIDGET_ID = 'w-weather-short';
// LMK100 display size and density (simulatedScreenCatalog).
test.use({ viewport: { width: 1280, height: 440 }, deviceScaleFactor: 1 });

const NOW = new Date(2026, 11, 30, 13, 0, 0).getTime();
const pad2 = (n: number) => String(n).padStart(2, '0');
const day = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const hour = (d: Date) => `${day(d)}T${pad2(d.getHours())}:00`;

function snapshot() {
  const hourly = Array.from({ length: 24 }, (_, i) => {
    const d = new Date(NOW + i * 3_600_000);
    return { time: hour(d), weatherCode: 61, temperatureC: 12, temperatureF: 54, precipitationProbabilityPct: 60, isDay: true };
  });
  const daily = Array.from({ length: 10 }, (_, i) => {
    const d = new Date(NOW + i * 86_400_000);
    return { date: day(d), weatherCode: 61, temperatureMinC: 10, temperatureMaxC: 15, temperatureMinF: 50, temperatureMaxF: 59, precipitationProbabilityMaxPct: 60 };
  });
  return {
    temperatureC: 12, temperatureF: 54, apparentTemperatureC: 11, apparentTemperatureF: 51, weatherCode: 3, condition: 'Overcast', isDay: true,
    humidityPct: 72, windKph: 11, locationLabel: 'Los Angeles, US', countryCode: 'US', asOf: hour(new Date(NOW)), hourly, daily,
  };
}

async function openImmersive(page: Page, skin: string | null, widgetPadding: number) {
  const record = {
    id: DEVICE_ID,
    displayName: 'weather short cell spec',
    capabilities: { surface: 'lcd-wide', family: 'lmk100', dpi: 218, touch: true },
    themeMode: 'dark',
    themeSyncWithDesktop: false,
    skin,
    widgetPadding,
    firstSeenAt: 1,
    lastSeenAt: 1,
    layout: {
      layoutSchemaVersion: 2,
      surface: 'lcd-wide',
      immersiveOnLoadWidgetId: WIDGET_ID,
      pages: [{ id: 'p1', widgets: [{ id: WIDGET_ID, type: 'weather', size: '4x2', col: 0, row: 0, config: { location: null } }] }],
    },
  };
  await page.clock.install({ time: NOW });
  await page.addInitScript(() => {
    if ('serviceWorker' in navigator) {
      Object.defineProperty(navigator, 'serviceWorker', { configurable: true, get: () => undefined });
    }
  });
  await page.routeWebSocket(/.*/, () => {});
  await page.route('**/sw.js', route => route.fulfill({ status: 404, body: '' }));
  await page.route('**/preferences', route => route.fulfill({ status: 404, body: '' }));
  await page.route('**/pair', route => route.fulfill({ status: 404, body: '' }));
  await page.route('**/defaults', route => route.fulfill({ status: 404, body: '' }));
  // Path predicates, not globs: a glob like **/api/weather** would also catch the dev server's src/api/weather.ts module.
  await page.route(url => url.pathname.startsWith('/api/weather'), route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(snapshot()) }));
  await page.route(url => url.pathname.startsWith('/panel/devices/'), route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: route.request().method() === 'GET' ? JSON.stringify(record) : 'null',
  }));
  await page.route('**/ping', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ service: 'nexus', version: 'test', initialized: true, platform: 'macos' }),
  }));
  await page.goto(`/panel/${DEVICE_ID}`);
  await expect(page.getByRole('dialog').getByText('Los Angeles, US')).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => page.evaluate(() => document.fonts.status)).toBe('loaded');
}

// Whether the conditions cell took its tight form, and how far, in layout px, any box inside it reaches past its bottom edge.
function conditionsCellOverflow(page: Page) {
  return page.evaluate(() => {
    const hero = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"] *'))
      .find(el => el.children.length === 0 && el.textContent === 'Los Angeles, US');
    let cell = hero?.parentElement ?? null;
    while (cell && getComputedStyle(cell).containerName !== 'weather-conditions') cell = cell.parentElement;
    if (!cell) return null;
    const box = cell.getBoundingClientRect();
    const scale = box.height / cell.clientHeight;
    let bottom = 0;
    for (const el of Array.from(cell.querySelectorAll('*'))) {
      const r = el.getBoundingClientRect();
      if (r.width && r.height) bottom = Math.max(bottom, (r.bottom - box.bottom) / scale);
    }
    // The hero card (location > card body > card) drops its full 0.75rem padding only in the tight form.
    const heroCard = hero?.parentElement?.parentElement;
    const tight = !!heroCard && parseFloat(getComputedStyle(heroCard).paddingTop) < 12;
    return { tight, bottom: Math.round(bottom * 10) / 10 };
  });
}

test.describe('Immersive Weather fits a short conditions cell on the LMK100', () => {
  for (const skin of [null, 'pixel']) {
    for (const widgetPadding of [0, 200]) {
      test(`hero and hourly strip stay inside the cell (${skin ?? 'default'} skin, ${widgetPadding}% padding)`, async ({ page }) => {
        await openImmersive(page, skin, widgetPadding);
        await expect(async () => {
          const overflow = await conditionsCellOverflow(page);
          expect(overflow, 'the conditions cell is a weather-conditions container').not.toBeNull();
          expect(overflow!.bottom, 'the hourly strip clips at the bottom').toBeLessThanOrEqual(0.5);
          expect(overflow!.tight, 'the short cell takes the tight form').toBe(true);
        }).toPass({ timeout: 5_000 });
      });
    }
  }
});
