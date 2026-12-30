// @vitest-environment node
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import postcss, { type Declaration, type Rule } from 'postcss';
import * as sass from 'sass';
import { describe, expect, it } from 'vitest';

const dir = dirname(fileURLToPath(import.meta.url));

function compile(file: string) {
  return postcss.parse(sass.compile(join(dir, file), { loadPaths: [dir] }).css);
}

function decls(rule: Rule): Record<string, string> {
  const out: Record<string, string> = {};
  rule.walkDecls((d: Declaration) => { out[d.prop] = d.value; });
  return out;
}

// Lengths in px with the padding factor and the edge zoom substituted; one value per radius component.
function radii(value: string, factor: number, zoom: number): number[] {
  const parts: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of value) {
    depth += ch === '(' ? 1 : ch === ')' ? -1 : 0;
    if (depth === 0 && /\s/.test(ch)) {
      if (cur && cur !== '/') parts.push(cur);
      cur = '';
    } else cur += ch;
  }
  if (cur && cur !== '/') parts.push(cur);
  return parts.map(p => {
    const js = p
      .replace(/var\(--panel-radius-factor, 1\)/g, String(factor))
      .replace(/var\(--panel-edge-zoom, 1\)/g, String(zoom))
      .replace(/(\d+(?:\.\d+)?)px/g, '$1')
      .replace(/calc\(/g, '(');
    return Function(`return ${js};`)() as number;
  });
}

describe('zoomed card layers match the card radius', () => {
  // The face and frame layers carry the edge zoom; WebKit and recent Chromium zoom an inherited radius again, which rounds the layers past the card's clip and leaves a gap between the face and the rim.
  it('the zoomed layers never inherit their radius', () => {
    const zoomed: Record<string, string>[] = [];
    compile('skinBase.scss').walkRules((rule: Rule) => {
      const d = decls(rule);
      if (d.zoom?.includes('--panel-edge-zoom')) zoomed.push(d);
    });
    expect(zoomed.length).toBeGreaterThan(0);
    for (const d of zoomed) {
      expect(d['border-radius']).toBeDefined();
      expect(d['border-radius']).not.toContain('inherit');
      expect(d['border-radius']).toContain('/ var(--panel-edge-zoom, 1)');
    }
  });

  // A multi-value card radius cannot be divided in one calc(), so the skin states the layer radius itself.
  it('Sketch layer radius is its card radius over the edge zoom', () => {
    let card = '';
    let layer = '';
    compile('sketch.scss').walkDecls((d: Declaration) => {
      if (d.prop === '--skin-card-radius' && d.value.includes('/')) card = d.value;
      if (d.prop === '--skin-card-layer-radius') layer = d.value;
    });
    expect(layer, 'sketch.scss declares --skin-card-layer-radius').not.toBe('');
    for (const [factor, zoom] of [[1, 1], [2, 1.613], [0.5, 2.4]]) {
      const c = radii(card, factor, zoom);
      const l = radii(layer, factor, zoom).map(v => v * zoom);
      expect(c).toHaveLength(8);
      l.forEach((v, i) => expect(v).toBeCloseTo(c[i], 6));
    }
  });
});
