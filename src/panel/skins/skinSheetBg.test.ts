// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CARD_FACE } from './skins';

// skinBase.scss aliases --backdrop-base to --bg; the editor sheet fills with it unless the skin sets --skin-sheet-bg, and must be opaque.
function skinBlocks(scss: string): { head: string; body: string }[] {
  const out: { head: string; body: string }[] = [];
  for (const m of scss.matchAll(/@include (skin(?:-light)?)\('[^']+'\)\s*\{/g)) {
    let depth = 1;
    let i = m.index! + m[0].length;
    const start = i;
    while (depth > 0 && i < scss.length) {
      if (scss[i] === '{') depth += 1;
      else if (scss[i] === '}') depth -= 1;
      i += 1;
    }
    out.push({ head: m[1], body: scss.slice(start, i - 1) });
  }
  return out;
}

// rgba()/hsla() with an alpha below 1, slash-alpha syntax, transparent, or a color-mix() with it.
function translucent(value: string): boolean {
  const v = value.trim();
  if (/transparent/.test(v)) return true;
  const alpha = /(?:,|\/)\s*([\d.]+%?)\s*\)\s*$/.exec(v);
  if (!alpha || !/^(rgba?|hsla?)\(/.test(v)) return false;
  const a = alpha[1].endsWith('%') ? parseFloat(alpha[1]) / 100 : parseFloat(alpha[1]);
  return /^(rgba|hsla)\(/.test(v) || v.includes('/') ? a < 1 : false;
}

function cardFill(body: string): string | null {
  const bg = /\n\s*--bg:\s*([^;]+);/.exec(body);
  if (bg) return bg[1].trim();
  const kit = /@include kit\(\s*[^,]+,\s*((?:rgba?|hsla?)\([^)]*\)|[^,]+),/.exec(body);
  return kit ? kit[1].trim() : null;
}

const files = readdirSync(__dirname).filter(f => f.endsWith('.scss') && !f.startsWith('_'));

const panelCss = readFileSync(join(__dirname, '..', 'PanelApp.module.scss'), 'utf8');

describe('the editor sheet fill is opaque in every skin', () => {
  it('reads --skin-sheet-bg before --backdrop-base', () => {
    const fills = [...panelCss.matchAll(/\n(\.editor[^{\n]*\.editorSheet|\.editorSheet) \{[^}]*?\n\s*background: ([^;]+);/g)].map(m => m[2]);
    expect(fills.length).toBeGreaterThanOrEqual(2);
    for (const fill of fills) expect(fill).toBe('var(--skin-sheet-bg, var(--backdrop-base))');
  });

  it('the Background sheet dock composites over the same fill', () => {
    const settings = readFileSync(join(__dirname, '..', 'editor', 'PanelThemeSettings.module.scss'), 'utf8');
    const dock = /\n\.backgroundDock \{[^}]*?\n\s*background: ([^;]+);/.exec(settings);
    expect(dock?.[1]).toBe('linear-gradient(var(--surface), var(--surface)), var(--skin-sheet-bg, var(--backdrop-base))');
  });

  it('light Blueprint overrides the dark sheet fill its selector also matches', () => {
    const light = skinBlocks(readFileSync(join(__dirname, 'blueprint.scss'), 'utf8')).find(b => b.head === 'skin-light');
    expect(light?.body).toMatch(/--skin-sheet-bg:\s*var\(--bg\);/);
  });

  for (const file of files) {
    const blocks = skinBlocks(readFileSync(join(__dirname, file), 'utf8'));
    blocks.forEach(({ head, body }) => {
      const fill = cardFill(body);
      if (!fill || !translucent(fill)) return;
      it(`${file} ${head} declares an opaque --skin-sheet-bg over its translucent card`, () => {
        const base = /--skin-sheet-bg:\s*([^;]+);/.exec(body);
        expect(base, `${file} ${head} sets --skin-sheet-bg`).not.toBeNull();
        expect(translucent(base![1])).toBe(false);
      });
    });
  }

  it('Glass sheets fill with its composited card face', () => {
    const blocks = skinBlocks(readFileSync(join(__dirname, 'glass.scss'), 'utf8'));
    const base = (head: string) => /--skin-sheet-bg:\s*([^;]+);/.exec(blocks.find(b => b.head === head)!.body)![1].trim();
    expect(base('skin')).toBe(CARD_FACE.glass.dark);
    expect(base('skin-light')).toBe(CARD_FACE.glass.light);
  });
});
