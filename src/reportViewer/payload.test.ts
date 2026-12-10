// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { VIEWER_STRING_KEYS } from './payload';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
// Read only by the range-preset picker, which the report's session window never renders.
const RANGE_CONTROL_KEYS = [
  'monitoring.history.rangeAriaLabel',
  // The process list's live-only parts: the frozen notice, privacy icons and the Unsigned badge.
  'monitoring.history.process.frozenNotice',
  // The sort dropdown is hidden in the report.
  'monitoring.history.process.sortAriaLabel',
  'monitoring.history.process.sortName',
  'monitoring.history.process.sortRecent',
  'monitoring.history.process.sortUsage',
  'monitoring.privacy.icon.screen',
  'monitoring.privacy.since',
  'monitoring.privacy.until',
  'monitoring.processDetail.info.unsigned',
  // The detail card's rows the report never carries data for: file facts, dates and the copy buttons.
  'monitoring.processDetail.copied',
  'monitoring.processDetail.copy',
  'monitoring.processDetail.info.path',
  'monitoring.processDetail.info.sha256',
  'monitoring.processDetail.info.created',
  'monitoring.processDetail.info.modified',
  'monitoring.processDetail.info.started',
  'monitoring.processDetail.info.firstSeen',
];
const keysIn = (source: string) => [...source.matchAll(/\bt\(\s*['"]([a-zA-Z0-9_.]+)['"]/g)].map(m => m[1]);

describe('VIEWER_STRING_KEYS', () => {
  it('covers every key the shared components and the viewer read', () => {
    const sources = [
      '../components/common/TimeSeriesChart/TimeSeriesChart.tsx',
      '../components/common/Tabs/Tabs.tsx',
      '../components/common/SearchInput/SearchInput.tsx',
      '../components/common/HoverTooltip/HoverTooltip.tsx',
      './ReportViewer.tsx',
      '../panel/widgets/frames/ReportChart.tsx',
      '../panel/widgets/frames/reportSummary.ts',
      '../panel/widgets/frames/SessionCaptureBody.tsx',
      '../panel/widgets/monitoring/page/MetricHistorySection.tsx',
      '../panel/widgets/monitoring/page/ProcessListSection.tsx',
      '../panel/widgets/monitoring/page/ProcessDetailView.tsx',
      '../panel/widgets/monitoring/page/appWindowHelpers.ts',
      '../panel/widgets/monitoring/page/metricHistoryHelpers.ts',
    ];
    const missing = sources.flatMap(s => keysIn(read(s))).filter(k => !VIEWER_STRING_KEYS.includes(k) && !RANGE_CONTROL_KEYS.includes(k));
    expect(missing).toEqual([]);
  });

  it('covers the labels of the Monitoring tabs the report offers and the fan-speed hints', () => {
    const tabs = [...read('../panel/widgets/monitoring/page/monitoringTabs.tsx').matchAll(/labelKey: '([^']+)'/g)].map(m => m[1]);
    const hints = [...read('../panel/widgets/monitoring/page/MetricHistorySection.tsx').matchAll(/'(monitoring\.history\.rpm\.[a-zA-Z]+)'/g)].map(m => m[1]);
    // Detailed is live-only and never offered.
    expect([...tabs, ...hints].filter(k => k !== 'monitoring.tab.detailed' && !VIEWER_STRING_KEYS.includes(k))).toEqual([]);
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
