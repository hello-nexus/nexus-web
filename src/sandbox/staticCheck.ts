// The SDK's own static source check, run on a Wingman widget's source in the renderer. It is sdk/cli/analyze.mjs, the code
// `nexus-app validate` runs, so every branch of the source is read by the one implementation, including the loading, error and
// pending-approval states a render never draws. The TypeScript compiler it needs is its own chunk, fetched only when a render runs.

import type { SourceDiagnostic, SourceManifest } from '../../sdk/cli/analyze.mjs';
import { getMarketplaceListing } from '../widgets/marketplaceRegistry';
import { fetchBundleFile } from '../panel/widgets/marketplace/useSdkBundle';
import { reportAppErrorSettled } from '../telemetry/appErrorReporting';
import { noteContractDropped } from './renderCapture';
import limits from '../../sdk/docs/wingman/limits.json';

const MAX_REPORTS = 12;

/** The diagnostics for `text`, without the manifest-level ones (the service already validates the manifest). */
export async function checkWidgetSource(text: string, manifest: SourceManifest): Promise<SourceDiagnostic[]> {
  const [tsModule, analyze, catalog] = await Promise.all([
    import('typescript'),
    import('../../sdk/cli/analyze.mjs'),
    import('../../sdk/docs/catalog.json'),
  ]);
  const ts = (tsModule as { default?: unknown }).default ?? tsModule;
  return analyze.validateSource({ ts, catalog: catalog.default, manifest, text }).filter((d) => d.file !== 'manifest.json');
}

export function formatSourceDiagnostic(d: SourceDiagnostic): string {
  const where = d.line ? ` (line ${d.line})` : '';
  return `${d.message}${where} [${d.code}]${d.fix ? `. Fix: ${d.fix}` : ''}`;
}

/** The service keeps a finding with this prefix outside the bound on contract findings (WidgetCaptureSignal.UnavailablePrefix), so it is never the one that gets dropped. */
export const UNAVAILABLE_PREFIX = 'static check unavailable';

function unavailable(appId: string, reason: string): Promise<void> {
  return reportAppErrorSettled(appId, 'prop-contract', new Error(`${UNAVAILABLE_PREFIX}: ${reason}`));
}

/**
 * Reads the widget's source from the service, checks it, and resolves once each finding has reached the error path the model
 * reads back. When the check cannot run it says so on that same path, so a render never reads as clean because nothing looked.
 * Once `signal` is aborted nothing more is reported: the caller has already told the model the check was unavailable.
 */
export async function reportWidgetSourceIssues(appId: string, signal?: AbortSignal): Promise<void> {
  try {
    const listing = getMarketplaceListing(appId);
    if (!listing) return await unavailable(appId, 'the widget is not listed yet');
    const blob = await fetchBundleFile(appId, 'widget.mjs', listing.version);
    if (signal?.aborted) return;
    if (!blob) return await unavailable(appId, 'the widget source could not be read from the service');
    const source = await blob.text();
    if (signal?.aborted) return;
    const diagnostics = await checkWidgetSource(source, { id: appId, capabilities: listing.capabilities, settings: listing.settings });
    if (signal?.aborted) return;
    const all = diagnostics.filter((d) => d.severity === 'error');
    // Findings past the cap are never posted, so the capture is told how many there were.
    noteContractDropped(all.length - MAX_REPORTS);
    await Promise.all(all.slice(0, MAX_REPORTS).map((d) => reportAppErrorSettled(appId, 'prop-contract', new Error(formatSourceDiagnostic(d)))));
  } catch (e) {
    if (signal?.aborted) return;
    await unavailable(appId, e instanceof Error && e.message ? e.message : 'the check failed to run');
  }
}

/**
 * The longest a render page waits on the host-side checks before it reports ready without them. It is a share of the
 * service's mount window (limits.json), so a stalled fetch or compiler load delays the report by a bounded amount.
 */
export const HOST_CHECK_DEADLINE_MS = (limits.render.mountTimeoutSeconds * 1000) / 4;

function formatDuration(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${Number((ms / 1000).toFixed(1))} s`;
}

/**
 * Resolves when `checks` settle or the deadline passes. A deadline is reported to the model as an unavailable check, not skipped,
 * and `onTimeout` runs first so the checks stop reporting: a finding that lands after that would contradict it.
 */
export async function settleHostChecks(appId: string, checks: Promise<unknown>, deadlineMs: number = HOST_CHECK_DEADLINE_MS, onTimeout?: () => void): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<'timed-out'>((resolve) => { timer = setTimeout(() => resolve('timed-out'), deadlineMs); });
  const outcome = await Promise.race([checks.then(() => 'settled' as const, () => 'settled' as const), deadline]);
  clearTimeout(timer);
  if (outcome === 'timed-out') {
    onTimeout?.();
    await unavailable(appId, `timed out after ${formatDuration(deadlineMs)}`);
  }
}
