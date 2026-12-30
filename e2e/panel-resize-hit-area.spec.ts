// The resize corners of a widget in Resize mode must be the same grab area on
// every skin and every Widget padding step: a skin draws the tile, never the
// editor's hit boxes. Walks skin x padding on a touch phone and on a
// display-bound monitor edited with the mouse.

import { test, expect, type Page } from '@playwright/test';
import { PANEL_SKINS } from '../src/panel/skins/skins';
import { PANEL_WIDGET_PADDING_MAX_PERCENT } from '../src/panel/engine/grid';

const DEVICE_ID = 'resize-hit-area-spec';
const SKINS: (string | null)[] = [null, ...PANEL_SKINS.map(s => s.id)];
// The Widget padding slider's steps (PANEL_WIDGET_PADDING_STEP; its module pulls in the service client).
const PANEL_WIDGET_PADDING_STEP = 25;
const PADDINGS = Array.from({ length: PANEL_WIDGET_PADDING_MAX_PERCENT / PANEL_WIDGET_PADDING_STEP + 1 }, (_, i) => i * PANEL_WIDGET_PADDING_STEP);
const SCREENSHOT_DIR = process.env.RESIZE_HIT_SCREENSHOT_DIR;

interface Combo { skin: string | null; padding: number; }
interface Input { surface: string; record: object; }

function record(c: Combo, input: Input) {
  return {
    id: DEVICE_ID, displayName: 'Resize spec', firstSeenAt: 0, lastSeenAt: 0,
    skin: c.skin, widgetPadding: c.padding, ...input.record,
    layout: {
      layoutSchemaVersion: 2, surface: input.surface, pages: [{ id: 'p1', widgets: [
        { id: 'w1', type: 'clock', size: '2x2', col: 0, row: 0 },
        { id: 'w2', type: 'stopwatch', size: '2x2', col: 2, row: 0 },
        { id: 'w3', type: 'timer', size: '4x2', col: 0, row: 2 },
      ] }],
    },
  };
}

async function stubService(page: Page, current: () => Combo, input: Input) {
  await page.addInitScript(() => {
    class NoopChannel {
      onmessage = null;
      postMessage() {}
      close() {}
      addEventListener() {}
      removeEventListener() {}
      dispatchEvent() { return true; }
    }
    (window as unknown as { BroadcastChannel: unknown }).BroadcastChannel = NoopChannel;
    if ('serviceWorker' in navigator) Object.defineProperty(navigator, 'serviceWorker', { configurable: true, get: () => undefined });
  });
  await page.route('**/sw.js', r => r.fulfill({ status: 404, body: '' }));
  await page.route('**/panel/devices/**', r => r.request().method() === 'GET'
    ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(record(current(), input)) })
    : r.fulfill({ status: 200, contentType: 'application/json', body: 'null' }));
  await page.route('**/preferences', r => r.fulfill({ status: 404, body: '' }));
  await page.route('**/pair', r => r.fulfill({ status: 404, body: '' }));
  await page.route('**/defaults', r => r.fulfill({ status: 404, body: '' }));
  await page.route('**/ping', r => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ service: 'nexus', version: 'test', initialized: true, platform: 'macos' }),
  }));
}

async function openResize(page: Page, c: Combo) {
  await page.locator('[data-panel-widget-id="w1"]').waitFor({ timeout: 60_000 });
  if (c.skin) await expect(page.locator(`[data-panel-skin="${c.skin}"]`).first()).toBeAttached();
  else await expect(page.locator('[data-panel-skin]')).toHaveCount(0);
  await page.locator('[data-panel-widget-id="w1"]').click({ button: 'right' });
  await page.getByRole('button', { name: /resize/i }).first().click();
  await page.locator('[data-freeform-frame] [data-corner]').first().waitFor({ state: 'attached' });
}

// Each corner's box relative to its tile corner, and whether the topmost
// element at its center and at its outermost pixel is the handle itself.
async function measure(page: Page) {
  return page.evaluate(() => {
    const tile = document.querySelector('[data-panel-widget-id="w1"]')!.getBoundingClientRect();
    return Array.from(document.querySelectorAll<HTMLElement>('[data-freeform-frame] [data-corner]')).map(h => {
      const r = h.getBoundingClientRect();
      const corner = h.dataset.corner!;
      const outerX = corner.endsWith('l') ? r.left + 1 : r.right - 1;
      const outerY = corner.startsWith('t') ? r.top + 1 : r.bottom - 1;
      const owns = (x: number, y: number) => {
        const el = document.elementFromPoint(x, y);
        return el === h || h.contains(el);
      };
      return {
        corner,
        width: Math.round(r.width),
        height: Math.round(r.height),
        // The drawn bracket: it must be no bigger than what takes the press.
        bracket: Math.round(parseFloat(getComputedStyle(h, '::before').width)),
        // Distance from the tile's matching corner: the box hugs it on every skin.
        dx: Math.round(corner.endsWith('l') ? r.left - tile.left : tile.right - r.right),
        dy: Math.round(corner.startsWith('t') ? r.top - tile.top : tile.bottom - r.bottom),
        center: owns(r.left + r.width / 2, r.top + r.height / 2),
        outer: owns(outerX, outerY),
      };
    });
  });
}

const INPUTS = [
  {
    name: 'touch', minHit: 44,
    use: { viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
    input: { surface: 'phone', record: {} },
  },
  {
    name: 'mouse', minHit: 28,
    use: { viewport: { width: 1280, height: 720 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
    input: { surface: 'monitor', record: { displayId: 'resize-spec-display', capabilities: { surface: 'monitor', touch: false, cssWidth: 1280, cssHeight: 720, dpr: 1 } } },
  },
] as const;

for (const input of INPUTS) {
  test.describe(`${input.name} resize corners`, () => {
    test.use(input.use);

    test('every skin and padding gets the same grab area', async ({ page }) => {
      test.setTimeout(30 * 60_000);
      let combo: Combo = { skin: null, padding: 100 };
      await stubService(page, () => combo, input.input);
      await page.goto(`/panel/${DEVICE_ID}`);
      await openResize(page, combo);
      const reference = await measure(page);
      expect(reference.every(h => h.width >= input.minHit && h.height === h.width && h.bracket === h.width && h.center && h.outer), JSON.stringify(reference)).toBe(true);

      const mismatches: string[] = [];
      for (const skin of SKINS) {
        for (const padding of PADDINGS) {
          combo = { skin, padding };
          await page.reload();
          await openResize(page, combo);
          const got = await measure(page);
          if (JSON.stringify(got) !== JSON.stringify(reference)) {
            mismatches.push(`${skin ?? 'stock'} @ ${padding}%: ${JSON.stringify(got)}`);
          }
          if (SCREENSHOT_DIR && padding === 100) {
            await page.screenshot({ path: `${SCREENSHOT_DIR}/${input.name}-${skin ?? 'stock'}.png` });
          }
        }
      }
      expect(mismatches, `reference ${JSON.stringify(reference)}`).toEqual([]);
    });

    if (input.name === 'mouse') {
      test('a press on the tile outside the corners still moves the widget', async ({ page }) => {
        const combo: Combo = { skin: 'bubblegum', padding: PANEL_WIDGET_PADDING_MAX_PERCENT };
        await stubService(page, () => combo, input.input);
        await page.goto(`/panel/${DEVICE_ID}`);
        await openResize(page, combo);
        const tile = page.locator('[data-panel-widget-id="w1"]');
        const before = (await tile.boundingBox())!;
        const corner = (await page.locator('[data-freeform-frame] [data-corner="tl"]').boundingBox())!;
        // Just past the corner's grab box, on the tile's own body.
        const x = corner.x + corner.width + 4;
        const y = corner.y + corner.height + 4;
        expect(await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.closest('[data-corner]') == null, [x, y])).toBe(true);
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x, y + before.height * 1.25, { steps: 12 });
        await page.mouse.move(x, y + before.height * 2.5, { steps: 12 });
        await page.mouse.up();
        await expect.poll(async () => Math.round((await tile.boundingBox())!.y - before.y)).toBeGreaterThan(before.height / 2);
        expect(Math.round((await tile.boundingBox())!.height)).toBe(Math.round(before.height));
      });
    }
  });
}
