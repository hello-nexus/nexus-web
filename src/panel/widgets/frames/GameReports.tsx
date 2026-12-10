import { useEffect, useState, type ReactNode } from 'react';
import { Activity, Trash2 } from 'lucide-react';
import { Button } from '../../../components/common/Button/Button';
import {
  fetchGameReport,
  type FpsSession,
  type GameReport,
} from '../../../api/fps';
import { useUnitPrefs } from '../../../hooks/useUiSettings';
import { useTranslation } from '../../../lib/i18n';
import { SessionCaptureBody } from './SessionCaptureBody';
import { ExportReportButton } from './ExportReportButton';
import { hasHardwareSeries } from './sessionReportMatch';
import { monitoringHistoryCovers, requestOpenMonitoringRange } from '../monitoring/monitoringRangeNav';
import { useMonitoringRetentionDays } from '../../../hooks/useMonitoringRetentionDays';
import styles from './FramesPage.module.scss';

/**
 * The right side of a selected session in a game's Session Captures: the
 * report's stats and every graph when the session has hardware data, else
 * the `fallback` (the plain FPS timeline) for a session with no report or
 * one that only recorded FPS.
 */
export function SessionCapture({ session, reportId, fallback, onDelete }: {
  session: FpsSession;
  reportId: string | null;
  fallback: ReactNode;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const retentionDays = useMonitoringRetentionDays();
  const { numberFormat, timeFormat, dateFormat, monitoringTempUnit } = useUnitPrefs();
  const [loaded, setLoaded] = useState<{ id: string; report: GameReport | null } | null>(null);

  useEffect(() => {
    if (!reportId) return;
    let cancelled = false;
    fetchGameReport(reportId).then(r => { if (!cancelled) setLoaded({ id: reportId, report: r }); });
    return () => { cancelled = true; };
  }, [reportId]);

  if (!reportId) return <>{fallback}</>;
  if (loaded?.id !== reportId) return null;
  const report = loaded.report;
  if (!report || !hasHardwareSeries(report)) return <>{fallback}</>;
  return (
    <div className={styles.captureCol}>
      <div className={styles.captureActions}>
        {monitoringHistoryCovers(report.endedUtcMs, retentionDays) && (
          <Button size="sm" tone="neutral" icon={<Activity size={14} />} onClick={() => requestOpenMonitoringRange(report.startedUtcMs, report.endedUtcMs, retentionDays)}>
            {t('frames.viewInMonitoring')}
          </Button>
        )}
        <ExportReportButton session={session} gameName={report.gameName} reportId={reportId} />
        <Button size="sm" tone="danger" icon={<Trash2 size={14} />} onClick={onDelete}>
          {t('frames.reports.delete')}
        </Button>
      </div>

      <SessionCaptureBody
        report={report}
        fullscreen={session.fullscreen}
        capped={session.capped}
        prefs={{ numberFormat, tempUnit: monitoringTempUnit, dateFormat, timeFormat }}
      />
    </div>
  );
}
