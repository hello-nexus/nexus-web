// @vitest-environment node
// End to end below the browser: the real SDK worker components (react 18 over the remote-dom polyfill)
// render into a real RemoteReceiver, and the watcher reads that receiver. This is the layer that shows an
// unknown prop really reaches the host as an attribute and a nested object arrives intact.

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import '../../../sdk/node_modules/@remote-dom/core/build/esm/polyfill/polyfill.mjs';
import '../../../sdk/node_modules/@remote-dom/react/build/esm/polyfill.mjs';
import { RemoteReceiver } from '@remote-dom/core/receivers';
import { BatchingRemoteConnection } from '../../../sdk/node_modules/@remote-dom/core/build/esm/elements.mjs';

// Pin the SDK files to their own react 18 whatever the host's react 19 would resolve to.
vi.mock('react', async () => ({ default: await import('../../../sdk/node_modules/react/index.js'), ...(await import('../../../sdk/node_modules/react/index.js')) }));

const reportAppError = vi.fn();
vi.mock('../../telemetry/appErrorReporting', () => ({ reportAppError: (...a: unknown[]) => reportAppError(...a) }));

// The worker side needs ONE copy of remote-dom (polyfill, elements, batching): the sdk's own, as in the worker bundle.
// The SDK files resolve their own react 18 from sdk/node_modules; the test must use the same copy.
/* eslint-disable @typescript-eslint/no-explicit-any */
let h: (...a: any[]) => unknown;
let UI: Record<string, unknown>;
let createRoot: (el: unknown) => { render(n: unknown): void };

beforeAll(async () => {
  const react: any = await import('../../../sdk/node_modules/react');
  const dom: any = await import('../../../sdk/node_modules/react-dom/client');
  h = react.createElement;
  createRoot = dom.createRoot;
  UI = (await import('../../../sdk/runtime/ui')) as Record<string, unknown>;
});

afterEach(() => { reportAppError.mockReset(); });

function renderTree(node: () => unknown): { receiver: RemoteReceiver; mount: () => void } {
  const receiver = new RemoteReceiver();
  const root = (globalThis as any).document.createElement('remote-root');
  root.connect(new BatchingRemoteConnection({
    call: (...a: any[]) => (receiver.connection.call as any)(...a),
    mutate: (records: any) => receiver.connection.mutate(records),
  }));
  (globalThis as any).document.body.appendChild(root);
  return { receiver, mount: () => createRoot(root).render(node()) };
}

describe('watchWidgetProps over the real worker components', () => {
  it('reports the Tabs value-for-key mistake and an unknown prop, once each', async () => {
    const { watchWidgetProps } = await import('../propContractWatch');
    const { collectUnknownProps } = await import('../../../sdk/runtime/unknownProps');
    const { receiver, mount } = renderTree(() => h((UI as any).Stack, { gap: 4 },
      h((UI as any).Tabs, { tabs: [{ value: 'cpu', label: 'CPU' }], value: 'cpu' }),
      h((UI as any).Text, { value: 'x', sizee: 14 })));
    const stop = watchWidgetProps(receiver, 'local.wingman.probe', async () => collectUnknownProps((globalThis as any).document.body));
    mount();
    await vi.waitFor(() => expect(reportAppError.mock.calls.length).toBe(3), { timeout: 3000 });
    stop();
    const messages = reportAppError.mock.calls.map((c) => (c[2] as Error).message);
    expect(messages.some((m) => m.includes('Tabs tabs entry has no field `value`') && m.includes('[unknown-field]'))).toBe(true);
    expect(messages.some((m) => m.includes('Tabs tabs entry is missing the required field `key`'))).toBe(true);
    expect(messages.some((m) => m.includes('Text has no prop `sizee`') && m.includes('did you mean `size`?'))).toBe(true);
    expect(new Set(messages).size).toBe(messages.length);
    expect(reportAppError.mock.calls.every((c) => c[0] === 'local.wingman.probe' && c[1] === 'prop-contract')).toBe(true);
  });
});
