// A tray button acts on pointerup; the browser then sends that touch's mouse
// events and click onto whatever the press put under the finger (the new sheet
// backdrop, or the docked Deck). CDP touch is what the panel renderer injects.

import { test, expect, type Page } from '@playwright/test';

const DEVICE_ID = 'sheet-touch-open-spec';
// LMK100 display size and density (simulatedScreenCatalog).
test.use({ viewport: { width: 1280, height: 440 }, deviceScaleFactor: 1, hasTouch: true });

async function gotoPanel(page: Page, skin: string | null, themeMode: 'light' | 'dark') {
  const record = {
    id: DEVICE_ID,
    displayName: 'sheet touch open spec',
    capabilities: { surface: 'lcd-wide', family: 'lmk100', dpi: 218, touch: true },
    themeMode,
    themeSyncWithDesktop: false,
    skin,
    firstSeenAt: 1,
    lastSeenAt: 1,
    layout: {
      layoutSchemaVersion: 2,
      surface: 'lcd-wide',
      pages: [{ id: 'p1', widgets: [{ id: 'w-clock', type: 'clock', size: '2x2', col: 0, row: 0 }] }],
      // Bottom-docked Deck, under the tray's tiles.
      docked: { id: 'w-deck', type: 'deck', size: '4x1', col: 2, row: 2 },
    },
  };
  await page.addInitScript(() => {
    if ('serviceWorker' in navigator) {
      Object.defineProperty(navigator, 'serviceWorker', { configurable: true, get: () => undefined });
    }
    const w = window as unknown as { __deckClicks: number };
    w.__deckClicks = 0;
    document.addEventListener('click', e => {
      if ((e.target as Element | null)?.closest?.('[data-widget-type="deck"]')) w.__deckClicks += 1;
    }, true);
  });
  await page.routeWebSocket(/.*/, () => {});
  await page.route('**/sw.js', route => route.fulfill({ status: 404, body: '' }));
  await page.route('**/preferences', route => route.fulfill({ status: 404, body: '' }));
  await page.route('**/pair', route => route.fulfill({ status: 404, body: '' }));
  await page.route('**/defaults', route => route.fulfill({ status: 404, body: '' }));
  await page.route(url => url.pathname.startsWith('/panel/devices/'), route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: route.request().method() === 'GET' ? JSON.stringify(record) : 'null',
  }));
  await page.route('**/ping', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ service: 'nexus', version: 'test', initialized: true, platform: 'windows' }),
  }));
  await page.goto(`/panel/${DEVICE_ID}`);
  await page.locator('[data-panel-widget-id="w-clock"]').waitFor({ timeout: 15_000 });
}

async function touch(page: Page, points: { x: number; y: number }[]) {
  const client = await page.context().newCDPSession(page);
  try {
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...points[0], id: 1 }] });
    for (const p of points.slice(1)) {
      await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...p, id: 1 }] });
    }
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await client.detach();
  }
}

// Swipe up from the bottom edge opens the actions tray.
async function openTray(page: Page) {
  const { width, height } = page.viewportSize()!;
  const x = width - 180;
  await touch(page, Array.from({ length: 11 }, (_, i) => ({ x, y: height - 4 - i * 20 })));
  await expect(page.getByRole('button', { name: 'Add widget' })).toBeInViewport();
}

async function tapButton(page: Page, name: string) {
  const box = await page.getByRole('button', { name }).boundingBox();
  if (!box) throw new Error(`no ${name} button`);
  await touch(page, [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }]);
}

// The sheet's entry animation outlasts the touch's follow-up click, which would close the sheet.
function sheetSettled(page: Page) {
  return page.locator('[role="dialog"]').evaluate(el => {
    const own = [el, el.querySelector('aside')].flatMap(node => node?.getAnimations() ?? []);
    return Promise.all(own.map(a => a.finished)).then(() => undefined);
  });
}

function sheetFillAlpha(page: Page) {
  return page.locator('[role="dialog"] aside').evaluate(el => {
    const m = /rgba?\(([^)]+)\)/.exec(getComputedStyle(el).backgroundColor);
    const parts = m ? m[1].split(/[\s,/]+/).filter(Boolean) : [];
    return parts.length === 4 ? Number(parts[3]) : 1;
  });
}

test.describe('a tap on a tray button opens its sheet on a touch panel', () => {
  for (const [button, mode] of [['Add widget', 'catalog'], ['Theme', 'panelSettings'], ['Background', 'panelSettings']] as const) {
    test(`${button} stays open and the tap reaches nothing under it`, async ({ page }) => {
      await gotoPanel(page, 'glass', 'light');
      await openTray(page);
      await tapButton(page, button);
      const dialog = page.locator(`[role="dialog"][data-mode="${mode}"]`);
      await expect(dialog).toHaveAttribute('data-state', 'open');
      await sheetSettled(page);
      await expect(dialog).toHaveAttribute('data-state', 'open');
      expect(await page.evaluate(() => (window as unknown as { __deckClicks: number }).__deckClicks)).toBe(0);
    });
  }

  test('a backdrop tap still closes the sheet', async ({ page }) => {
    await gotoPanel(page, null, 'dark');
    await openTray(page);
    await tapButton(page, 'Add widget');
    const dialog = page.locator('[role="dialog"][data-mode="catalog"]');
    await expect(dialog).toHaveAttribute('data-state', 'open');
    await sheetSettled(page);
    await touch(page, [{ x: 200, y: 200 }]);
    await expect(dialog).toHaveCount(0);
  });
});

test.describe('sheets are opaque in every skin whose card face is translucent', () => {
  for (const [skin, mode] of [['glass', 'light'], ['glass', 'dark'], ['blueprint', 'dark'], [null, 'light']] as const) {
    test(`${skin ?? 'default'} ${mode}`, async ({ page }) => {
      await gotoPanel(page, skin, mode);
      await openTray(page);
      // A mouse click, so this checks the fill alone.
      await page.getByRole('button', { name: 'Add widget' }).click();
      await expect(page.locator('[role="dialog"][data-mode="catalog"]')).toHaveAttribute('data-state', 'open');
      expect(await sheetFillAlpha(page)).toBe(1);
    });
  }
});
