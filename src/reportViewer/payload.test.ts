// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { VIEWER_STRING_KEYS } from './payload';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const keysIn = (source: string) => [...source.matchAll(/\bt\(\s*['"]([a-zA-Z0-9_.]+)['"]/g)].map(m => m[1]);

describe('VIEWER_STRING_KEYS', () => {
  it('covers every key the shared components and the viewer read', () => {
    const sources = [
      '../components/common/TimeSeriesChart/TimeSeriesChart.tsx',
      '../components/common/Tabs/Tabs.tsx',
      '../components/common/HoverTooltip/HoverTooltip.tsx',
      './ReportViewer.tsx',
      '../panel/widgets/frames/ReportChart.tsx',
      '../panel/widgets/frames/reportSummary.ts',
    ];
    const missing = sources.flatMap(s => keysIn(read(s))).filter(k => !VIEWER_STRING_KEYS.includes(k));
    expect(missing).toEqual([]);
  });

  it('covers the chart spec titles and series names', () => {
    const specs = read('../panel/widgets/frames/reportCharts.ts');
    const keys = [...specs.matchAll(/(?:titleKey|nameKey): '([^']+)'/g)].map(m => m[1]);
    expect(keys.filter(k => !VIEWER_STRING_KEYS.includes(k))).toEqual([]);
  });

  it('lists only keys that exist in the English strings', () => {
    const en = JSON.parse(read('../locales/en.json')) as Record<string, string>;
    expect(VIEWER_STRING_KEYS.filter(k => !(k in en))).toEqual([]);
  });
});
