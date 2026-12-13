import { useMemo, type ReactNode } from 'react';
import { Card } from '../../../components/common/Card/Card';
import type { GameReport } from '../../../api/fps';
import { useTranslation } from '../../../lib/i18n';
import type { DateFormat, NumberFormat, TempUnit, TimeFormat } from '../../../lib/units';
import { chartSpecs, pointsOf, reportLeftLanePx } from './reportCharts';
import { ReportChart } from './ReportChart';
import { captureStats } from './reportSummary';
import styles from './FramesPage.module.scss';

export interface CaptureUnitPrefs {
  numberFormat: NumberFormat;
  tempUnit: TempUnit;
  dateFormat: DateFormat;
  timeFormat: TimeFormat;
}

/**
 * A session capture's stats card and every graph that has data. Shared by the Frames page and the
 * standalone report's Summary tab, so the two cannot drift apart.
 */
export function SessionCaptureBody({ report, fullscreen, capped, prefs, title, subtitle }: {
  report: GameReport;
  fullscreen: boolean;
  capped: boolean;
  prefs: CaptureUnitPrefs;
  /** A heading for the stats card; the Frames page names the game in its own top bar and passes none. */
  title?: ReactNode;
  subtitle?: ReactNode;
}) {
  const { t } = useTranslation();
  const { numberFormat, tempUnit, dateFormat, timeFormat } = prefs;
  const charts = useMemo(() => chartSpecs(numberFormat, tempUnit), [numberFormat, tempUnit]);
  // A chart with no data is dropped here, so an old report without frametime
  // series leaves no empty slot or stray gap.
  const shown = charts.filter(spec => spec.series.some(s => pointsOf(report, s.id, spec.convert).length > 0));
  const leftLanePx = reportLeftLanePx(report, shown);
  const wide = shown.filter(spec => spec.height !== undefined);
  const grid = shown.filter(spec => spec.height === undefined);

  return (
    <>
      <Card title={title} subtitle={subtitle}>
        <dl className={styles.captureStats}>
          {captureStats({
            startedUtcMs: report.startedUtcMs,
            durationSec: (report.endedUtcMs - report.startedUtcMs) / 1000,
            avgFps: report.avgFps,
            low1Fps: report.low1Fps,
            maxCpuTemp: report.maxCpuTemp,
            maxGpuTemp: report.maxGpuTemp,
            fullscreen,
            capped,
          }, t, { numberFormat, tempUnit, dateFormat, timeFormat }).map(stat => (
            <CaptureStat key={stat.key} label={stat.label} value={stat.value} />
          ))}
        </dl>
      </Card>
      <div className={styles.reportCharts}>
        {wide.map(spec => <ReportChart key={spec.titleKey} report={report} spec={spec} timeFormat={timeFormat} leftLanePx={leftLanePx} />)}
        {grid.length > 0 && (
          <div className={styles.reportGrid}>
            {grid.map(spec => <ReportChart key={spec.titleKey} report={report} spec={spec} timeFormat={timeFormat} leftLanePx={leftLanePx} />)}
          </div>
        )}
      </div>
    </>
  );
}

function CaptureStat({ label, value }: { label: string; value: string }) {
  return (
    <div className={styles.captureStat}>
      <dt className={styles.captureStatLabel}>{label}</dt>
      <dd className={styles.captureStatValue}>{value}</dd>
    </div>
  );
}
