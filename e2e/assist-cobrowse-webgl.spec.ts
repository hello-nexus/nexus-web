import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { buildSync } from 'esbuild';

// A WebGL2 canvas that does not preserve its drawing buffer, as the lighting preview's is,
// sampled by the real co-browse sampler in a real browser.

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');

const ENTRY = `
import { createCanvasSampler, grabCanvas, hookAnimationFrames } from ${JSON.stringify(join(ROOT, 'src/app/cobrowse/canvasSampler.ts'))};
import { notifyCanvasDrawn, setCanvasDrawnListener } from ${JSON.stringify(join(ROOT, 'src/lib/canvasDrawnHook.ts'))};

window.__start = (announce, frameHook) => {
  const canvas = document.getElementById('gl');
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false });
  const frames = [];
  const sampler = createCanvasSampler({
    send: (m) => { if (m.type === 'canvas') frames.push(m.bytes); },
    canSend: () => true,
    nodeIdOf: () => 1,
    grab: grabCanvas,
    pointer: () => null,
  });
  if (frameHook) hookAnimationFrames(() => sampler.tick());
  setInterval(() => sampler.tick(), 50);
  if (announce) setCanvasDrawnListener((c) => sampler.drawn(c));
  const draw = () => {
    gl.clearColor(1, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (announce) notifyCanvasDrawn(canvas);
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
  window.__frames = frames;
};

window.__brightest = async () => {
  let best = 0;
  for (const bytes of window.__frames) {
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/webp' }));
    const probe = document.createElement('canvas');
    probe.width = bitmap.width;
    probe.height = bitmap.height;
    const ctx = probe.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    const px = ctx.getImageData(bitmap.width >> 1, bitmap.height >> 1, 1, 1).data;
    best = Math.max(best, px[0]);
  }
  return { frames: window.__frames.length, red: best };
};
`;

let script = '';

test.beforeAll(() => {
  const out = buildSync({ stdin: { contents: ENTRY, resolveDir: ROOT, loader: 'ts' }, bundle: true, write: false, format: 'iife', target: 'es2022', logLevel: 'error' });
  script = out.outputFiles[0].text;
});

async function run(page: Page, announce: boolean, frameHook: boolean) {
  await page.setContent('<canvas id="gl" width="300" height="150" style="width:300px;height:150px"></canvas>');
  await page.addScriptTag({ content: script });
  await page.evaluate(([a, f]) => (window as unknown as { __start: (x: boolean, y: boolean) => void }).__start(a, f), [announce, frameHook]);
  await page.waitForTimeout(1500);
  return page.evaluate(() => (window as unknown as { __brightest: () => Promise<{ frames: number; red: number }> }).__brightest());
}

test('a WebGL canvas without preserveDrawingBuffer is sampled with its picture when the renderer announces its draw', async ({ page }) => {
  const result = await run(page, true, true);
  expect(result.frames).toBeGreaterThan(0);
  expect(result.red).toBeGreaterThan(200);
});

test('the announced draw is sampled even when the timer tick is the only other sampler', async ({ page }) => {
  const result = await run(page, true, false);
  expect(result.red).toBeGreaterThan(200);
});

test('a timer tick outside the draw reads the cleared buffer, so the checks above can fail', async ({ page }) => {
  const result = await run(page, false, false);
  expect(result.frames).toBeGreaterThan(0);
  expect(result.red).toBeLessThan(20);
});
