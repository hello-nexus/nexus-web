// The SDK's own static check on a widget's source: a type error in a branch the render never draws is still reported.
import { afterEach, describe, expect, it, vi } from 'vitest';

const settled = vi.fn<(...args: unknown[]) => Promise<void>>(() => Promise.resolve());
vi.mock('../../telemetry/appErrorReporting', () => ({ reportAppErrorSettled: (...a: unknown[]) => settled(...a) }));
const listing = { id: 'local.wingman.fetch-demo', version: '1.0.1', capabilities: { 'net.fetch': ['api.open-meteo.com'], dispatch: [], 'sensors.read': [] }, settings: [] };
vi.mock('../../widgets/marketplaceRegistry', () => ({ getMarketplaceListing: (id: string) => (id === listing.id ? listing : undefined) }));
const bundle = vi.hoisted(() => ({ text: '', fail: false, gate: null as Promise<void> | null }));
vi.mock('../../panel/widgets/marketplace/useSdkBundle', () => ({
  fetchBundleFile: async (_id: string, file: string, version: string) => {
    if (bundle.fail) throw new Error('the code route refused the session');
    await bundle.gate;
    return file === 'widget.mjs' && version === '1.0.1' ? new Blob([bundle.text]) : null;
  },
}));

import milanWeather from './fixtures/milanWeatherBasis.widget.txt?raw';
import { getContractDropped } from '../renderCapture';
import { checkWidgetSource, formatSourceDiagnostic, reportWidgetSourceIssues, settleHostChecks } from '../staticCheck';

afterEach(() => { settled.mockClear(); bundle.fail = false; bundle.gate = null; });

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

describe('a shipped widget', () => {
  it('gets the three bad-type findings the SDK CLI reports for Stack basis={0}', async () => {
    const text = milanWeather;
    const found = await checkWidgetSource(text, { id: listing.id, capabilities: { 'net.fetch': ['api.open-meteo.com'], dispatch: [], 'sensors.read': [] }, settings: [] });
    const errors = found.filter((d) => d.severity === 'error');
    expect(errors.map((d) => [d.code, d.line, d.message])).toEqual([
      ['bad-type', 21, 'Stack basis expects a string, got 0'],
      ['bad-type', 30, 'Stack basis expects a string, got 0'],
      ['bad-type', 36, 'Stack basis expects a string, got 0'],
    ]);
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

  const messages = () => settled.mock.calls.map((c) => (c[2] as Error).message);

  it('says the static check is unavailable, instead of staying silent, when the widget is not listed', async () => {
    await reportWidgetSourceIssues('local.wingman.missing');
    expect(messages()).toEqual(['static check unavailable: the widget is not listed yet']);
  });

  it('says so when the source cannot be read, and when reading or the compiler throws', async () => {
    listing.version = '9.9.9';
    await reportWidgetSourceIssues(listing.id);
    listing.version = '1.0.1';
    bundle.fail = true;
    await reportWidgetSourceIssues(listing.id);
    expect(messages()).toEqual([
      'static check unavailable: the widget source could not be read from the service',
      'static check unavailable: the code route refused the session',
    ]);
  });

  it('counts the findings past the cap as dropped, and posts only the cap', async () => {
    // One bad tone per line, so each is its own finding.
    const rows = Array.from({ length: 15 }, () => "    h(Badge, { label: 'x', tone: 12 }),").join('\n');
    bundle.text = `const { SDK, UI, React } = globalThis.__nexusRuntime;
const { mount } = SDK;
const { Stack, Badge } = UI;
const h = React.createElement;
function App() {
  return h(Stack, null,
${rows}
  );
}
mount(App);
`;
    const before = getContractDropped();
    await reportWidgetSourceIssues(listing.id);
    expect(settled.mock.calls.length).toBe(12);
    expect(getContractDropped() - before).toBeGreaterThanOrEqual(3);
  });

  it('reports a clean source as nothing at all', async () => {
    bundle.text = WIDGET.replace('tone: 12', "tone: 'warn'").replace('basis: 12', "basis: '12px'");
    await reportWidgetSourceIssues(listing.id);
    expect(settled).not.toHaveBeenCalled();
  });
});

describe('settleHostChecks', () => {
  const messages = () => settled.mock.calls.map((c) => (c[2] as Error).message);

  it('resolves without a report when the checks settle in time, even if one of them failed', async () => {
    await settleHostChecks(listing.id, Promise.all([Promise.resolve(), Promise.reject(new Error('x'))]), 5000);
    expect(settled).not.toHaveBeenCalled();
  });

  it('gives up at the deadline, and tells the model the check was unavailable', async () => {
    await settleHostChecks(listing.id, new Promise(() => undefined), 20);
    expect(messages()).toEqual(['static check unavailable: timed out after 20 ms']);
    expect(settled.mock.calls[0][1]).toBe('prop-contract');
  });

  it('names a deadline of a second or more in seconds, with a fraction only when it has one', async () => {
    await settleHostChecks(listing.id, new Promise(() => undefined), 1000);
    await settleHostChecks(listing.id, new Promise(() => undefined), 1500);
    expect(messages()).toEqual(['static check unavailable: timed out after 1 s', 'static check unavailable: timed out after 1.5 s']);
  });

  it('stops the source check from reporting after the deadline, so a late finding never contradicts the timeout', async () => {
    bundle.text = WIDGET;
    let release!: () => void;
    bundle.gate = new Promise<void>((r) => { release = r; });
    const abort = new AbortController();
    const check = reportWidgetSourceIssues(listing.id, abort.signal);
    await settleHostChecks(listing.id, new Promise(() => undefined), 0, () => abort.abort());
    release();
    await check;
    expect(messages()).toEqual(['static check unavailable: timed out after 0 ms']);
  });

  it('stays silent about a read failure that lands after the deadline', async () => {
    let fail!: (e: Error) => void;
    bundle.gate = new Promise<void>((_, rej) => { fail = rej; });
    const abort = new AbortController();
    const check = reportWidgetSourceIssues(listing.id, abort.signal);
    await settleHostChecks(listing.id, new Promise(() => undefined), 0, () => abort.abort());
    fail(new Error('late failure'));
    await check;
    expect(messages()).toEqual(['static check unavailable: timed out after 0 ms']);
  });
});
