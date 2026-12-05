import { describe, expect, it } from 'vitest';
import { forcePaintOutsideTile, parseWidgetRenderSegment, widgetRenderLayout } from './WidgetRenderPage';
import { RESERVED_PANEL_PATH_SEGMENTS } from './panelRouting';
import { DESKTOP_GRID_REFERENCE_CELL, readRuntimePanelGrid } from '../panel/engine/panelGrid';
import { PANEL_WIDGET_PADDING_DEFAULT_PERCENT, panelWidgetPaddingRatio } from '../panel/engine/grid';
import { buildPanelTheme, resolveEffectivePanelTheme } from '../panel/theme/panelTheme';
import policy from '../../sdk/docs/wingman/policy.json';

const SURFACE = 'desktop';

describe('parseWidgetRenderSegment', () => {
  it.each([
    ['widget-render~local.wingman.cpu-temp~2x2~Ab-_09xYz', { appId: 'local.wingman.cpu-temp', size: '2x2', captureId: 'Ab-_09xYz' }],
    ['widget-render~local.wingman.a~4x2~cap1', { appId: 'local.wingman.a', size: '4x2', captureId: 'cap1' }],
    ['widget-render%7Elocal.wingman.a%7E1x1%7Ecap1', { appId: 'local.wingman.a', size: '1x1', captureId: 'cap1' }],
  ])('reads %s', (segment, expected) => {
    expect(parseWidgetRenderSegment(segment)).toEqual(expected);
  });

  it.each([
    undefined,
    '',
    'phone',
    'abc123',
    'widget-render~',
    'widget-render~local.wingman.a',
    'widget-render~local.wingman.a~2x2',
    'widget-render~local.wingman.a~2x2~cap1~extra',
    'widget-render~bad id~2x2~cap1',
    'widget-render~local.wingman.a~big~cap1',
    'widget-render~..%2F..~2x2~cap1',
    'widget-render~local.wingman.a~2x2~bad%20id',
    '%E0%A4%A',
  ])('rejects %s', (segment) => {
    expect(parseWidgetRenderSegment(segment)).toBeNull();
  });

  it('is not a reserved panel path segment, so a device id can never collide with it', () => {
    expect(RESERVED_PANEL_PATH_SEGMENTS.has('widget-render')).toBe(false);
    expect(parseWidgetRenderSegment('widget-render')).toBeNull();
  });
});

describe('widgetRenderLayout', () => {
  it('places one widget of the app at the origin of a desktop layout', () => {
    const layout = widgetRenderLayout('local.wingman.a', '4x2');
    expect(layout.surface).toBe('desktop');
    expect(layout.pages).toHaveLength(1);
    expect(layout.pages[0].widgets).toEqual([
      { id: 'render-widget', type: 'app:local.wingman.a', size: '4x2', col: 0, row: 0 },
    ]);
  });
});

describe('render policy', () => {
  it('uses the dashboard grid cell and gap the panel renderer lays tiles out with', () => {
    expect(policy.render.cellPx).toBe(DESKTOP_GRID_REFERENCE_CELL);
    expect(policy.render.gapPx).toBeCloseTo(panelWidgetPaddingRatio(PANEL_WIDGET_PADDING_DEFAULT_PERCENT) * DESKTOP_GRID_REFERENCE_CELL, 5);
  });
});

describe('desktop tile geometry', () => {
  it('lays the tile out at the default widget padding whatever the user chose, from a grid that starts at the origin', () => {
    const base = { ...buildPanelTheme(null, null), widgetPadding: 20 };
    expect(resolveEffectivePanelTheme(base, SURFACE).widgetPadding).toBe(PANEL_WIDGET_PADDING_DEFAULT_PERCENT);
    expect(readRuntimePanelGrid(SURFACE).padding).toBe(0);
  });
});

describe('forcePaintOutsideTile', () => {
  it('flips a marker of the configured size in the corner over several frames, then removes it', async () => {
    const frames: Array<() => void> = [];
    const colours: string[] = [];
    const done = forcePaintOutsideTile(document, (cb) => { frames.push(cb); });
    const marker = document.getElementById('nexus-render-paint') as HTMLElement | null;
    expect(marker).not.toBeNull();
    expect(marker!.style.width).toBe(`${policy.render.paintMarkerPx}px`);
    expect(marker!.style.height).toBe(`${policy.render.paintMarkerPx}px`);
    expect(marker!.style.position).toBe('fixed');
    while (frames.length > 0) {
      frames.shift()!();
      colours.push(marker!.style.background);
    }
    await done;
    expect(colours.length).toBeGreaterThanOrEqual(2);
    expect(new Set(colours).size).toBe(2);
    expect(document.getElementById('nexus-render-paint')).toBeNull();
  });
});
