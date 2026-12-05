// The SDK's own static check on a widget's source: a type error in a branch the render never draws is still reported.
import { afterEach, describe, expect, it, vi } from 'vitest';

const settled = vi.fn<(...args: unknown[]) => Promise<void>>(() => Promise.resolve());
vi.mock('../../telemetry/appErrorReporting', () => ({ reportAppErrorSettled: (...a: unknown[]) => settled(...a) }));
const listing = { id: 'local.wingman.fetch-demo', version: '1.0.1', capabilities: { 'net.fetch': ['api.open-meteo.com'], dispatch: [], 'sensors.read': [] }, settings: [] };
vi.mock('../../widgets/marketplaceRegistry', () => ({ getMarketplaceListing: (id: string) => (id === listing.id ? listing : undefined) }));
const bundle = vi.hoisted(() => ({ text: '' }));
vi.mock('../../panel/widgets/marketplace/useSdkBundle', () => ({
  fetchBundleFile: async (_id: string, file: string, version: string) => (file === 'widget.mjs' && version === '1.0.1' ? new Blob([bundle.text]) : null),
}));

import { checkWidgetSource, formatSourceDiagnostic, reportWidgetSourceIssues } from '../staticCheck';

afterEach(() => { settled.mockClear(); });

// The loading branch is the only one a render draws until the host is approved: the badge and the stack never appear.
const WIDGET = `const { SDK, UI, React } = globalThis.__nexusRuntime;
const { mount, useFetch } = SDK;
const { Stack, Text, Badge } = UI;
const h = React.createElement;
function App() {
  const { data, error } = useFetch('https://api.open-meteo.com/v1/forecast');
  if (!data && !error) return h(Text, { value: 'Loading' });
  if (error) return h(Badge, { label: 'Needs approval', tone: 12 });
  return h(Stack, { basis: 12 }, h(Text, { value: String(data) }));
}
mount(App);
`;

const manifest = { id: listing.id, capabilities: listing.capabilities, settings: [] };

describe('checkWidgetSource', () => {
  it('reports type errors in branches that are not drawn while loading', async () => {
    const found = await checkWidgetSource(WIDGET, manifest);
    const messages = found.map(formatSourceDiagnostic);
    expect(messages.some((m) => m.includes('Badge tone') && m.includes('[bad-type]') && m.includes('(line 8)'))).toBe(true);
    expect(messages.some((m) => m.includes('Stack basis expects a string, got 12') && m.includes('(line 9)'))).toBe(true);
  });

  it('is silent for a source that follows the contract, and never returns manifest-level findings', async () => {
    const clean = WIDGET.replace('tone: 12', "tone: 'warn'").replace('basis: 12', "basis: '12px'");
    const found = await checkWidgetSource(clean, manifest);
    expect(found.filter((d) => d.severity === 'error')).toEqual([]);
    expect(found.every((d) => d.file !== 'manifest.json')).toBe(true);
  });
});

describe('reportWidgetSourceIssues', () => {
  it('reads the source from the service and reports each error through the error path the model reads back', async () => {
    bundle.text = WIDGET;
    await reportWidgetSourceIssues(listing.id);
    const reports = settled.mock.calls.map((c) => ({ id: c[0], path: c[1], message: (c[2] as Error).message }));
    expect(reports.every((r) => r.id === listing.id && r.path === 'prop-contract')).toBe(true);
    expect(reports.some((r) => r.message.includes('Badge tone'))).toBe(true);
    expect(reports.some((r) => r.message.includes('Stack basis'))).toBe(true);
  });

  it('reports nothing for an unknown widget or an unreadable source', async () => {
    await reportWidgetSourceIssues('local.wingman.missing');
    bundle.text = '';
    listing.version = '9.9.9';
    await reportWidgetSourceIssues(listing.id);
    listing.version = '1.0.1';
    expect(settled).not.toHaveBeenCalled();
  });
});
