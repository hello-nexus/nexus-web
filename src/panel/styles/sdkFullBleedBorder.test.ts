// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Pins the border-width override that keeps full-bleed SDK content flush with its card's rounded clip.
describe('SDK full-bleed widget has no border-box inset', () => {
  it('zeroes the panel-card border width for marketplace widget types', () => {
    const src = readFileSync(join(__dirname, 'tokens.scss'), 'utf8');
    const rule = /\.panel-card\[data-widget-type\^='app:'\][^{]*\.panel-card\[data-widget-type\^='marketplace:'\][^{]*\{([^}]*)\}/;
    const match = src.match(rule);
    expect(match, 'expected a .panel-card[data-widget-type] override in tokens.scss').not.toBeNull();
    expect(match![1]).toMatch(/border-width:\s*0/);
  });

  it('gives an SDK card in the catalog a hover and focus ring that does not need a border', () => {
    const src = readFileSync(join(__dirname, '..', 'PanelApp.module.scss'), 'utf8');
    for (const prefix of ['app:', 'marketplace:']) {
      for (const state of ['hover', 'focus-visible']) {
        expect(src).toContain(`&:not(.catalogCellDisabled):${state} .cell[data-widget-type^='${prefix}']`);
      }
    }
    expect(src).toMatch(/\.cell\[data-widget-type\^='marketplace:'\] \{\s*box-shadow: 0 0 0 1px var\(--panel-accent\);/);
  });

  it('pads both horizontal sides of the catalog scroller so outer rings are not clipped on column 0', () => {
    const src = readFileSync(join(__dirname, '..', 'editor', 'PanelWidgetCatalog.module.scss'), 'utf8');
    const scroller = src.match(/\.scroller\s*\{([^}]*)\}/);
    expect(scroller, 'expected .scroller block in PanelWidgetCatalog.module.scss').not.toBeNull();
    expect(scroller![1]).toMatch(/padding:\s*0\s+[2-9]px\s*;/);
  });

  it('lifts the selected catalog tile above unselected siblings and below dragging tiles', () => {
    const src = readFileSync(join(__dirname, '..', 'PanelApp.module.scss'), 'utf8');
    const selected = src.match(/\.catalogCellSelected\s*\{[^}]*?z-index:\s*(\d+)\s*;/s);
    const dragging = src.match(/\.catalogCellDragging\s*\{[^}]*?z-index:\s*(\d+)\s*;/s);
    expect(selected, 'expected z-index on .catalogCellSelected').not.toBeNull();
    expect(dragging, 'expected z-index on .catalogCellDragging').not.toBeNull();
    expect(Number(selected![1])).toBeGreaterThan(0);
    expect(Number(selected![1])).toBeLessThan(Number(dragging![1]));
  });
});
