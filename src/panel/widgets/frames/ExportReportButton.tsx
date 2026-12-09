import { useState } from 'react';
import { Download } from 'lucide-react';
import { Button } from '../../../components/common/Button/Button';
import type { FpsSession } from '../../../api/fps';
import { useUnitPrefs } from '../../../hooks/useUiSettings';
import { useTranslation } from '../../../lib/i18n';
import { reportError } from '../../../telemetry/errorReporting';
import styles from './FramesPage.module.scss';

/** Saves the session as a self-contained HTML report. The exporter loads on click, so the page carries none of it. */
export function ExportReportButton({ session, gameName, reportId }: { session: FpsSession; gameName: string; reportId: string | null }) {
  const { t, language } = useTranslation();
  const { timeFormat, dateFormat, numberFormat, monitoringTempUnit } = useUnitPrefs();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const run = async () => {
    setBusy(true);
    setFailed(false);
    try {
      const { exportSessionReport } = await import('./exportReport/exportSessionReport');
      await exportSessionReport({
        session, gameName, reportId, language: language ?? 'en', t,
        prefs: { timeFormat, dateFormat, numberFormat, tempUnit: monitoringTempUnit },
      });
    } catch (err) {
      reportError(err, 'app', 'frames report export');
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button size="sm" tone="neutral" icon={<Download size={14} />} loading={busy} onClick={() => void run()}>
        {t('frames.reports.export')}
      </Button>
      {failed && <span role="alert" className={styles.reportNote}>{t('frames.reports.exportFailed')}</span>}
    </>
  );
}
