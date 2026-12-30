// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import * as sass from 'sass';
import postcss from 'postcss';

const css = sass.compile(join(__dirname, 'ClipboardRow.module.scss'), { logger: sass.Logger.silent }).css;

// Every selector that paints a fill on a row (`.row` in its last compound).
function rowFillSelectors(): string[] {
  const out: string[] = [];
  postcss.parse(css).walkRules((rule) => {
    const fill = rule.nodes.some(n => n.type === 'decl' && /^background/.test(n.prop) && !/^(none|transparent)$/.test(n.value.trim()));
    if (!fill) return;
    for (const sel of rule.selectors) {
      const last = sel.trim().split(/\s+/).pop() ?? '';
      if (last.startsWith('.row')) out.push(sel.trim());
    }
  });
  return out;
}

describe('ClipboardRow fill', () => {
  it('lights a row only while Copied or Failed shows, or under a mouse that has not just pressed', () => {
    const selectors = rowFillSelectors();
    expect(selectors.length).toBeGreaterThan(0);
    for (const sel of selectors) {
      if (sel.includes(':hover')) {
        expect(sel, 'hover must need a real mouse (touch latches :hover after a tap)').toMatch(/body\[data-pointer=["']?mouse["']?\]/);
        expect(sel, 'hover must stand down after a press until the pointer moves').toMatch(/html:not\(\[data-nx-hover=["']?off["']?\]\)/);
      } else {
        expect(sel, 'a resting fill may only come from the copy status').toMatch(/^\.row\[data-status=["']?(copied|failed)["']?\]$/);
      }
    }
  });

  it('gives Copied and Failed the same fill', () => {
    const selectors = rowFillSelectors();
    expect(selectors.some(s => /data-status=["']?copied/.test(s))).toBe(true);
    expect(selectors.some(s => /data-status=["']?failed/.test(s))).toBe(true);
  });
});
