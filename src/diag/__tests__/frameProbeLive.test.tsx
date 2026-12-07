import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import { RemoteReceiver } from '@remote-dom/core/receivers';
import { ROOT_ID, NODE_TYPE_ELEMENT, MUTATION_TYPE_INSERT_CHILD } from '@remote-dom/core';

afterEach(() => { cleanup(); window.history.replaceState({}, '', '/'); vi.resetModules(); });

describe('frameProbe phase counters on a panel path', () => {
  it('counts mutations, sprite renders and message spans', async () => {
    window.history.replaceState({}, '', '/panel');
    vi.resetModules();
    const probe = await import('../frameProbe');
    const { RemoteTree } = await import('../../sandbox/RemoteTree');
    expect(probe.DIAG_ON).toBe(true);

    const receiver = new RemoteReceiver();
    probe.instrumentReceiver(receiver);
    probe.diagMsgStart({ timeStamp: performance.now() });
    act(() => {
      receiver.connection.mutate([[MUTATION_TYPE_INSERT_CHILD, ROOT_ID, {
        id: 's1', type: NODE_TYPE_ELEMENT, element: 'ui-sprite',
        properties: { src: 'blob:x', cw: 32, ch: 32, cols: 1, frame: 0, x: 1, y: 2 }, attributes: {}, eventListeners: {}, children: [],
      }, 0]] as never);
    });
    render(<RemoteTree receiver={receiver} />);
    probe.diagMsgEnd();

    expect(probe.counters.nMut).toBe(1);
    expect(probe.counters.nMsg).toBe(1);
    expect(probe.counters.nRnd).toBeGreaterThan(0);
    expect(probe.counters.nSpr).toBeGreaterThan(0);
  });
});
