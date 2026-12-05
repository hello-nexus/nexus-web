// The SDK's own static source check, run on a Wingman widget's source in the renderer. It is sdk/cli/analyze.mjs, the code
// `nexus-app validate` runs, so every branch of the source is read by the one implementation, including the loading, error and
// pending-approval states a render never draws. The TypeScript compiler it needs is its own chunk, fetched only when a render runs.

import type { SourceDiagnostic, SourceManifest } from '../../sdk/cli/analyze.mjs';
import { getMarketplaceListing } from '../widgets/marketplaceRegistry';
import { fetchBundleFile } from '../panel/widgets/marketplace/useSdkBundle';
import { reportAppErrorSettled } from '../telemetry/appErrorReporting';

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

/** Reads the widget's source from the service, checks it, and resolves once each error has reached the error path the model reads back. */
export async function reportWidgetSourceIssues(appId: string): Promise<void> {
  const listing = getMarketplaceListing(appId);
  if (!listing) return;
  const blob = await fetchBundleFile(appId, 'widget.mjs', listing.version);
  if (!blob) return;
  const diagnostics = await checkWidgetSource(await blob.text(), { id: appId, capabilities: listing.capabilities, settings: listing.settings });
  const errors = diagnostics.filter((d) => d.severity === 'error').slice(0, MAX_REPORTS);
  await Promise.all(errors.map((d) => reportAppErrorSettled(appId, 'prop-contract', new Error(formatSourceDiagnostic(d)))));
}
