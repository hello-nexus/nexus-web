// The lyrics button on a media tile's album art must never cover a lyric line,
// and no clipping ancestor may cut the badge where it crosses the art's corner.
// Layout overlap is invisible to jsdom, so this renders every panel that offers
// a 2x4 tile, plus the 4x4 tile and the full-screen player, in a real browser,
// scrolls synthetic long lines past the button and checks every visible line
// against the button's box.

import { test, expect, type Page } from '@playwright/test';

const SOURCE = 'Spotify';
const WIDGET_ID = 'w-media-lyrics';
const SHOT_DIR = process.env.LYRICS_SHOT_DIR;

// Placeholder text only: long enough to wrap across the full art width.
const LINES = Array.from({ length: 40 }, (_, i) => ({
  timeMs: i * 1000,
  text: i % 5 === 4
    ? ''
    : `Placeholder line ${i + 1} runs long on purpose so it wraps across the whole width of the album art`,
}));

interface Variant {
  name: string;
  viewport: { width: number; height: number };
  record: Record<string, unknown>;
  size: string;
  // Opens the tile's full-screen player as the panel loads.
  immersive?: boolean;
}

const VARIANTS: Variant[] = [
  { name: 'q60', viewport: { width: 720, height: 1280 }, size: '2x4', record: { capabilities: { surface: 'q60', touch: false } } },
  { name: 'y70-medium', viewport: { width: 734, height: 2560 }, size: '2x4', record: { capabilities: { surface: 'y70', touch: true }, widgetSize: 'medium' } },
  { name: 'y70-compact', viewport: { width: 734, height: 2560 }, size: '2x4', record: { capabilities: { surface: 'y70', touch: true }, widgetSize: 'compact' } },
  { name: 'monitor-portrait', viewport: { width: 1080, height: 1920 }, size: '2x4', record: { capabilities: { surface: 'monitor', touch: true }, widgetSize: 'large' } },
  { name: 'y70-4x4', viewport: { width: 734, height: 2560 }, size: '4x4', record: { capabilities: { surface: 'y70', touch: true } } },
  { name: 'y70-fullscreen', viewport: { width: 734, height: 2560 }, size: '4x4', immersive: true, record: { capabilities: { surface: 'y70', touch: true } } },
  { name: 'lcd-wide-rotated', viewport: { width: 720, height: 1600 }, size: '2x4', record: { capabilities: { surface: 'lcd-wide', touch: false, cssWidth: 720, cssHeight: 1600 }, renderWidth: 720, renderHeight: 1600, rotation: 90 } },
];

function seedRecord(v: Variant) {
  const surface = (v.record.capabilities as { surface: string }).surface;
  return {
    id: `lyrics-${v.name}`,
    displayName: `lyrics ${v.name}`,
    ...v.record,
    layout: {
      layoutSchemaVersion: 2,
      surface,
      pages: [{ id: 'p1', widgets: [{ id: WIDGET_ID, type: 'media', size: v.size, col: 0, row: 0, config: { lyricsView: true } }] }],
      immersiveOnLoadWidgetId: v.immersive ? WIDGET_ID : undefined,
    },
  };
}

// Album art: a flat 1x1 PNG the art box scales up.
const ART_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkaPhfDwAFhwJ/lQZ5VQAAAABJRU5ErkJggg==', 'base64');

async function gotoPanel(page: Page, v: Variant, positionMs: number) {
  await page.addInitScript(() => {
    class NoopChannel {
      name: string;
      onmessage: ((ev: MessageEvent) => void) | null = null;
      constructor(name: string) { this.name = name; }
      postMessage() {}
      close() {}
      addEventListener() {}
      removeEventListener() {}
      dispatchEvent() { return true; }
    }
    (window as unknown as { BroadcastChannel: typeof NoopChannel }).BroadcastChannel = NoopChannel;
    if ('serviceWorker' in navigator) {
      Object.defineProperty(navigator, 'serviceWorker', { configurable: true, get: () => undefined });
    }
  });
  const record = seedRecord(v);
  const session = {
    sourceAppName: SOURCE,
    isFocused: true,
    song: { title: 'Placeholder Song', artist: 'Placeholder Artist', album: 'Placeholder Album', artVersion: 1 },
    playback: { playing: false, stopped: false, positionMs, durationMs: LINES.length * 1000, playbackRate: 1, shuffled: false, repeatMode: 'None' },
    controls: { isPrevEnabled: true, isNextEnabled: true, isPlayEnabled: true, isPauseEnabled: true, isSeekEnabled: true },
  };
  // Media sessions arrive as the multiplexed socket's "media" topic.
  await page.routeWebSocket(/\/ws(\?|$)/, ws => {
    ws.onMessage(message => {
      if (typeof message === 'string' && message.includes('"media"')) ws.send(JSON.stringify({ t: 'media', d: { [SOURCE]: session } }));
    });
  });
  await page.route('**/sw.js', route => route.fulfill({ status: 404, body: '' }));
  await page.route('**/panel/devices/**', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: route.request().method() === 'GET' ? JSON.stringify(record) : 'null',
  }));
  await page.route('**/api/media/lyrics-settings', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ enabled: true }) }));
  await page.route(`**/api/media/${SOURCE}/lyrics`, route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ instrumental: false, plain: "", lines: LINES }) }));
  await page.route(`**/api/media/${SOURCE}/album-art*`, route => route.fulfill({ status: 200, contentType: 'image/png', body: ART_PNG }));
  await page.route('**/preferences', route => route.fulfill({ status: 404, body: '' }));
  await page.route('**/pair', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ token: 'test-token' }) }));
  await page.route('**/ping', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ service: 'nexus', version: 'test', initialized: true, platform: 'windows' }),
  }));
  await page.setViewportSize(v.viewport);
  await page.goto(`/panel/${record.id}`);
}

// Every line row a lyrics box shows at least partly, intersected with that box's
// toggle, plus any clipping ancestor that cuts the toggle. `current` is the
// highlighted row's text in the last box in document order.
async function overlaps(page: Page) {
  return page.evaluate(() => {
    const boxes = Array.from(document.querySelectorAll('[data-testid="media-lyrics"]'));
    const hits: string[] = [];
    let current = '';
    let visible = boxes.length > 0;
    let checked = 0;
    for (const box of boxes) {
      const toggle = box.parentElement?.querySelector(':scope > button, :scope > span');
      if (!toggle) return { found: false, count: boxes.length, hits, current, visible: false, checked };
      const b = box.getBoundingClientRect();
      const t = toggle.getBoundingClientRect();
      // The full-screen player covers the grid tile; only the player is checked.
      if (!(boxes.length > 1 && box.closest('[data-panel-widget-id]'))) {
        checked += 1;
        // Opaque and the topmost hit-testable element at its center (nothing over it takes pointer-events: none).
        let opacity = 1;
        for (let el: Element | null = toggle; el; el = el.parentElement) opacity *= Number(getComputedStyle(el).opacity);
        const atToggle = document.elementFromPoint(t.left + t.width / 2, t.top + t.height / 2);
        if (opacity < 0.99 || !atToggle || !toggle.contains(atToggle)) visible = false;
      }
      for (const row of Array.from(box.firstElementChild?.children ?? [])) {
        if (/current/.test(row.className)) current = row.textContent ?? '';
        const range = document.createRange();
        range.selectNodeContents(row);
        for (const r of Array.from(range.getClientRects())) {
          const top = Math.max(r.top, b.top);
          const bottom = Math.min(r.bottom, b.bottom);
          if (bottom <= top) continue;
          if (r.left < t.right && r.right > t.left && top < t.bottom && bottom > t.top) {
            hits.push(row.textContent?.slice(0, 20) ?? '');
          }
        }
      }
      for (let el = toggle.parentElement; el && el !== document.body; el = el.parentElement) {
        if (getComputedStyle(el).overflow === 'visible') continue;
        const c = el.getBoundingClientRect();
        if (t.left < c.left - 0.5 || t.right > c.right + 0.5 || t.top < c.top - 0.5 || t.bottom > c.bottom + 0.5) hits.push('clipped');
      }
    }
    return { found: boxes.length > 0, count: boxes.length, hits, current, visible, checked };
  });
}

// Measures once no finite animation (tile intro, list slide) is still running.
async function settled(page: Page) {
  await page.locator('[data-testid="media-lyrics"] > [data-placed="true"]').first().waitFor({ timeout: 15_000 });
  await page.waitForFunction(() => document.getAnimations().every(a =>
    a.playState !== 'running' || !Number.isFinite(a.effect?.getComputedTiming().endTime as number)));
}

test.describe('media lyrics button placement', () => {
  for (const v of VARIANTS) {
    test(`${v.name}: the button never covers a lyric line`, async ({ page }) => {
      // Positions put the current line at the top, middle and end of the list.
      for (const positionMs of [0, 12_500, (LINES.length - 2) * 1000]) {
        await gotoPanel(page, v, positionMs);
        await settled(page);
        const result = await overlaps(page);
        expect(result.found).toBe(true);
        expect(result.visible).toBe(true);
        expect(result.checked).toBe(1);
        // The full-screen player draws its own box over the tile's.
        expect(result.count).toBe(v.immersive ? 2 : 1);
        expect(result.current).toContain(`line ${Math.floor(positionMs / 1000) + 1} `);
        expect(result.hits).toEqual([]);
        if (SHOT_DIR && positionMs === 12_500) {
          await page.screenshot({ path: `${SHOT_DIR}/${v.name}.png` });
        }
      }
    });
  }
});
