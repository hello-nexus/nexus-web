// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PANEL_WIDGET_PADDING_MAX_PERCENT } from '../engine/grid';

// Evaluates the resize frame's corner size straight from its stylesheet, so the numbers below pin the CSS that ships.
const scss = readFileSync(join(__dirname, 'FreeformResizeFrame.module.scss'), 'utf8');

function decl(block: string, name: string): string {
  const m = new RegExp(`${name}:\\s*([^;]+);`).exec(block);
  expect(m, `${name} declared`).not.toBeNull();
  return m![1].trim();
}

const frameBlock = scss.slice(scss.indexOf('.frame {'), scss.indexOf('}', scss.indexOf('.frame {')));
const touchBlock = scss.slice(scss.indexOf(".frame[data-touch='true'] {"), scss.indexOf('}', scss.indexOf(".frame[data-touch='true'] {")));
const HIT = decl(frameBlock, '--_hit');
const STOCK_ARM = decl(frameBlock, '--_stock-arm');
const HIT_MIN_MOUSE = decl(frameBlock, '--_hit-min');
const HIT_MIN_TOUCH = decl(touchBlock, '--_hit-min');

const clamp = (lo: number, v: number, hi: number) => Math.max(lo, Math.min(v, hi));

// CSS px lengths as plain numbers; only the functions the frame uses.
function evalCss(expr: string, vars: Record<string, string>): number {
  let js = expr;
  for (let i = 0; i < 5 && js.includes('var('); i++) {
    js = js.replace(/var\((--[\w-]+)\)/g, (_, name: string) => {
      expect(vars[name], `${name} is a known input`).toBeDefined();
      return `(${vars[name]})`;
    });
  }
  js = js.replace(/(\d+(?:\.\d+)?)px/g, '$1').replace(/calc\(/g, '(').replace(/max\(/g, 'Math.max(');
  return Function('clamp', `return ${js};`)(clamp) as number;
}

function cornerSize({ scale, upscale = 1, touch = false }: { scale: number; upscale?: number; touch?: boolean }): number {
  const vars: Record<string, string> = { '--_s': String(scale), '--_upscale': String(upscale) };
  vars['--_hit-min'] = String(evalCss(touch ? HIT_MIN_TOUCH : HIT_MIN_MOUSE, vars));
  vars['--_stock-arm'] = String(evalCss(STOCK_ARM, vars));
  return evalCss(HIT, vars);
}

// The stock skin's corner before the size stopped following skin and padding: the larger of
// the input minimum and its bracket, with --panel-card-radius-auto at the padding's radius factor.
function oldStockCorner(scale: number, factor: number, upscale: number, touch: boolean): number {
  const radius = clamp(16, 12.6 * scale, 40) * factor;
  return Math.max(touch ? 44 : 28 * upscale, Math.max(19 * scale, radius + 6 * scale));
}

describe('resize corner size', () => {
  it('reads no skin or padding token', () => {
    for (const expr of [HIT, STOCK_ARM, HIT_MIN_MOUSE, HIT_MIN_TOUCH]) {
      const vars = [...expr.matchAll(/var\((--[\w-]+)/g)].map(m => m[1]);
      expect(vars.every(v => ['--_s', '--_upscale', '--_hit-min', '--_stock-arm'].includes(v)), expr).toBe(true);
    }
  });

  it('draws the bracket at the grab box size', () => {
    expect(scss).not.toContain('--_arm');
    const before = scss.slice(scss.indexOf('&::before'), scss.indexOf('}', scss.indexOf('&::before')));
    expect(before).toContain('width: var(--_hit);');
    expect(before).toContain('height: var(--_hit);');
  });

  it('floors at the radius factor of the largest Widget padding', () => {
    expect(STOCK_ARM).toContain(`* ${PANEL_WIDGET_PADDING_MAX_PERCENT / 100} +`);
  });

  it.each([
    { scale: 0.908, mouse: 37.45, touch: 44 },
    { scale: 1, mouse: 38, touch: 44 },
    { scale: 1.5, mouse: 46.8, touch: 46.8 },
    { scale: 2, mouse: 62.4, touch: 62.4 },
    { scale: 2.5, mouse: 78, touch: 78 },
  ])('panel scale $scale: $mouse px mouse, $touch px touch', ({ scale, mouse, touch }) => {
    expect(cornerSize({ scale })).toBeCloseTo(mouse, 2);
    expect(cornerSize({ scale, touch: true })).toBeCloseTo(touch, 2);
  });

  it.each([
    { scale: 1, upscale: 2, size: 56 },
    { scale: 1.136, upscale: 1 / 0.4, size: 70 },
    { scale: 2, upscale: 1 / 0.75, size: 62.4 },
  ])('canvas preview upscale $upscale keeps the mouse minimum at 28 screen px', ({ scale, upscale, size }) => {
    expect(cornerSize({ scale, upscale })).toBeCloseTo(size, 2);
    expect(cornerSize({ scale, upscale }) / upscale).toBeGreaterThanOrEqual(28 - 1e-9);
  });

  it('is never smaller than the stock corner was at any padding, scale, preview or input', () => {
    for (const touch of [false, true]) {
      for (const upscale of [1, 1.5, 2.5]) {
        for (let scale = 0.5; scale <= 3.5; scale += 0.05) {
          for (let percent = 0; percent <= PANEL_WIDGET_PADDING_MAX_PERCENT; percent += 25) {
            const old = oldStockCorner(scale, percent / 100, upscale, touch);
            expect(cornerSize({ scale, upscale, touch }), `scale ${scale} padding ${percent}% upscale ${upscale} touch ${touch}`).toBeGreaterThanOrEqual(old - 1e-9);
          }
        }
      }
    }
  });
});
