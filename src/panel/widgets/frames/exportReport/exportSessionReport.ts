import { fetchGameReport, type FpsSession } from '../../../../api/fps';
import { fetchMonitoringHistory } from '../../../../api/monitoringHistory';
import { fetchService, fetchServiceBlob, pingService } from '../../../../api/service';
import type { SystemSpecs } from '../../../../hooks/useSystemSpecs';
import { saveBlobToFile } from '../../../../lib/saveFile';
import type { DateFormat, NumberFormat, TempUnit, TimeFormat } from '../../../../lib/units';
import { VIEWER_STRING_KEYS, type ReportPayload } from '../../../../reportViewer/payload';
import { buildReportHtml, reportFileName } from './buildReportHtml';
import { reportSpecsFrom } from './reportSpecs';
import { getAllCpuMemSeries } from '../../../../lib/monitoringStore';
import { fetchSessionMonitoring } from './sessionMonitoring';

export interface ExportInput {
  session: FpsSession;
  gameName: string;
  reportId: string | null;
  language: string;
  t: (key: string) => string;
  prefs: { timeFormat: TimeFormat; dateFormat: DateFormat; numberFormat: NumberFormat; tempUnit: TempUnit };
}

const VIEWER_BASE = '/report-viewer';
const FONT_PATH = '/fonts/lexend/lexend-latin.woff2';

async function serviceText(path: string): Promise<string> {
  // Unhashed file names: the query keeps a cached viewer from an older build from being paired with this build's payload.
  const blob = await fetchServiceBlob(`${path}?v=${Date.now()}`);
  const text = blob ? await blob.text() : '';
  // A dev server answers an unknown path with the app shell, not a 404.
  if (!text || text.trimStart().startsWith('<')) throw new Error(`report viewer asset missing: ${path}`);
  return text;
}

async function fontBase64(): Promise<string | undefined> {
  try {
    const blob = await fetchServiceBlob(FONT_PATH);
    if (!blob || blob.size === 0) return undefined;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(binary);
  } catch {
    return undefined;
  }
}

/** Foreground-app flags by process name from the live process list: the same source the Monitoring list groups by. */
function liveAppFlags(): Map<string, boolean> {
  const { cpuSeries, memSeries } = getAllCpuMemSeries();
  const flags = new Map<string, boolean>();
  for (const s of [...cpuSeries, ...memSeries]) if (s.isApp !== undefined) flags.set(s.name, s.isApp);
  return flags;
}

/** Builds the session's report file and saves it. Resolves false when the user cancels the save dialog; rejects when the viewer or its data cannot be had. */
export async function exportSessionReport(input: ExportInput): Promise<boolean> {
  const { session, gameName, reportId } = input;
  const [viewerJs, viewerCss, font, report, rawSpecs, ping] = await Promise.all([
    serviceText(`${VIEWER_BASE}/viewer.js`),
    serviceText(`${VIEWER_BASE}/viewer.css`),
    fontBase64(),
    reportId ? fetchGameReport(reportId) : Promise.resolve(null),
    fetchService<SystemSpecs>('/system/specs').catch(() => null),
    pingService().catch(() => null),
  ]);

  let fpsPoints: ReportPayload['fpsPoints'] = null;
  if (!report) {
    const history = await fetchMonitoringHistory({ from: session.startedUtcMs, to: session.endedUtcMs, series: 'fps' });
    if (!history.data || history.mocked) throw new Error('FPS history unavailable');
    fpsPoints = history.data.series.find(s => s.kind === 'fps')?.points ?? [];
  }

  // The run's whole span: the report's when there is one, else the row's own range the caller passed in.
  const monitoring = await fetchSessionMonitoring(
    report?.startedUtcMs ?? session.startedUtcMs,
    report?.endedUtcMs ?? session.endedUtcMs,
    rawSpecs?.pcName ?? '',
    rawSpecs?.primaryGpu ?? '',
    gameName,
    undefined,
    liveAppFlags(),
  );

  const payload: ReportPayload = {
    version: 1,
    language: input.language,
    strings: Object.fromEntries(VIEWER_STRING_KEYS.map(key => [key, input.t(key)])),
    prefs: input.prefs,
    gameName,
    // The running service's own version, as the sidebar label shows it.
    nexusVersion: ping?.version ?? __APP_VERSION__,
    exportedUtcMs: Date.now(),
    session: {
      startedUtcMs: session.startedUtcMs,
      endedUtcMs: session.endedUtcMs,
      focusedSec: session.focusedSec,
      avgFps: session.avgFps,
      p1Fps: session.p1Fps,
      dispW: session.dispW,
      dispH: session.dispH,
      refreshHz: session.refreshHz,
      fullscreen: session.fullscreen,
      capped: session.capped,
    },
    report,
    fpsPoints,
    specs: reportSpecsFrom(rawSpecs),
    monitoring,
  };

  const html = buildReportHtml({ payload, viewerJs, viewerCss, fontWoff2Base64: font });
  return saveBlobToFile(
    new Blob([html], { type: 'text/html' }),
    reportFileName(gameName, report?.startedUtcMs ?? session.startedUtcMs),
    [{ description: 'HTML', accept: { 'text/html': ['.html'] } }],
  );
}
