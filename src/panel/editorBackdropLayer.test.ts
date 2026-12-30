// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (file: string) => readFileSync(join(__dirname, file), 'utf8');
const css = read('PanelApp.module.scss');

function ruleZ(source: string, selector: string): number {
  const at = source.indexOf(`\n${selector} {`);
  expect(at, `${selector} exists`).toBeGreaterThan(-1);
  const body = source.slice(at, source.indexOf('\n}', at));
  const z = body.match(/\n\s*z-index:\s*(\d+);/);
  expect(z, `${selector} has a numeric z-index`).not.toBeNull();
  return Number(z![1]);
}

const zs = (source: string) => [...source.matchAll(/z-index:\s*(\d+);/g)].map(m => Number(m[1]));
const maxZ = (source: string) => Math.max(...zs(source));
const minZ = (source: string) => Math.min(...zs(source));

// The touch-surface sheet backdrop (Add widget, Pair remote, panel settings) shares
// the panel root's stacking context with the docked Deck and the panel chrome.
describe('editor sheet backdrop layer', () => {
  const backdrop = ruleZ(css, '.editorBackdrop');

  it('covers the docked widget layer and the panel chrome', () => {
    expect(backdrop).toBeGreaterThan(ruleZ(css, '.dockLayer'));
    expect(backdrop).toBeGreaterThan(ruleZ(css, '.panelPageIndicatorPosition'));
    expect(backdrop).toBeGreaterThan(maxZ(read('chrome/PanelActionsTray.module.scss')));
    expect(backdrop).toBeGreaterThan(maxZ(read('chrome/PanelControlCenter.module.scss')));
    expect(backdrop).toBeGreaterThan(maxZ(read('skins/skinBase.scss')));
  });

  it('stays under the widget being edited and the sentry, immersive and offline overlays', () => {
    expect(backdrop).toBeLessThan(minZ(read('overlays/PanelSentry.module.scss')));
    expect(backdrop).toBeLessThan(minZ(read('overlays/PanelImmersiveOverlay.module.scss')));
    expect(backdrop).toBeLessThan(ruleZ(css, ".panelRoot:not([data-surface='q60']) .cellEditorDocked"));
    expect(backdrop).toBeLessThan(minZ(read('overlays/PanelOfflineOverlay.module.scss')));
  });
});
