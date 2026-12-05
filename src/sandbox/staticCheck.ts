// The SDK's own static source check, run on a Wingman widget's source in the renderer. It is sdk/cli/analyze.mjs, the code
// `nexus-app validate` runs, so every branch of the source is read by the one implementation, including the loading, error and
// pending-approval states a render never draws. The TypeScript compiler it needs is its own chunk, fetched only when a render runs.

import type { SourceDiagnostic, SourceManifest } from '../../sdk/cli/analyze.mjs';
import { getMarketplaceListing } from '../widgets/marketplaceRegistry';
import { fetchBundleFile } from '../panel/widgets/marketplace/useSdkBundle';
import { reportAppErrorSettled } from '../telemetry/appErrorReporting';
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

function unavailable(appId: string, reason: string): Promise<void> {
  return reportAppErrorSettled(appId, 'prop-contract', new Error(`static check unavailable: ${reason}`));
}

/**
 * Reads the widget's source from the service, checks it, and resolves once each finding has reached the error path the model
 * reads back. When the check cannot run it says so on that same path, so a render never reads as clean because nothing looked.
 */
export async function reportWidgetSourceIssues(appId: string): Promise<void> {
  try {
    const listing = getMarketplaceListing(appId);
    if (!listing) return await unavailable(appId, 'the widget is not listed yet');
    const blob = await fetchBundleFile(appId, 'widget.mjs', listing.version);
    if (!blob) return await unavailable(appId, 'the widget source could not be read from the service');
    const diagnostics = await checkWidgetSource(await blob.text(), { id: appId, capabilities: listing.capabilities, settings: listing.settings });
    const errors = diagnostics.filter((d) => d.severity === 'error').slice(0, MAX_REPORTS);
    await Promise.all(errors.map((d) => reportAppErrorSettled(appId, 'prop-contract', new Error(formatSourceDiagnostic(d)))));
  } catch (e) {
    await unavailable(appId, e instanceof Error && e.message ? e.message : 'the check failed to run');
  }
}

/**
 * How long a render page waits for the host-side checks before it reports ready anyway: a quarter of the service's mount
 * window (limits.json), so a stalled fetch or compiler load can neither end the capture as never mounted nor hold it past that window.
 */
export const HOST_CHECK_DEADLINE_MS = (limits.render.mountTimeoutSeconds * 1000) / 4;

/** Resolves when `checks` settle or the deadline passes; a deadline is reported to the model as an unavailable check, not skipped. */
export async function settleHostChecks(appId: string, checks: Promise<unknown>, deadlineMs: number = HOST_CHECK_DEADLINE_MS): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<'timed-out'>((resolve) => { timer = setTimeout(() => resolve('timed-out'), deadlineMs); });
  const outcome = await Promise.race([checks.then(() => 'settled' as const, () => 'settled' as const), deadline]);
  clearTimeout(timer);
  if (outcome === 'timed-out') await unavailable(appId, `timed out after ${Math.round(deadlineMs / 1000)} s`);
}
