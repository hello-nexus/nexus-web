import { afterEach, describe, expect, it, vi } from 'vitest';
import { RemoteReceiver } from '@remote-dom/core/receivers';
import { ROOT_ID, NODE_TYPE_ELEMENT, MUTATION_TYPE_INSERT_CHILD, MUTATION_TYPE_UPDATE_PROPERTY } from '@remote-dom/core';

const reportAppError = vi.fn();
vi.mock('../../telemetry/appErrorReporting', () => ({ reportAppErrorSettled: (...a: unknown[]) => reportAppError(...a) }));

afterEach(() => { reportAppError.mockReset(); vi.useRealTimers(); });

const gauge = (value: unknown) => ({ id: 'g1', type: NODE_TYPE_ELEMENT, element: 'ui-gauge', properties: { value }, attributes: {}, eventListeners: {}, children: [] });
const update = (receiver: RemoteReceiver, prop: string, value: unknown) =>
  receiver.connection.mutate([[MUTATION_TYPE_UPDATE_PROPERTY, 'g1', prop, value]] as never);

describe('watchWidgetProps reporting', () => {
  it('advances Undo once for a clean live render and never for an empty or failed tree', async () => {
    const { watchWidgetProps, flushContractScan } = await import('../propContractWatch');
    for (const valid of [true, false]) {
      const id = 'local.wingman.probe';
      const receiver = new RemoteReceiver();
      const working = vi.fn();
      const stop = watchWidgetProps(receiver, id, async () => [], working);
      await flushContractScan(id);
      expect(working).not.toHaveBeenCalled();
      receiver.connection.mutate([[MUTATION_TYPE_INSERT_CHILD, ROOT_ID, gauge(valid ? 42 : 'oops'), 0]] as never);
      await flushContractScan(id);
      update(receiver, 'value', 43);
      await flushContractScan(id);
      expect(working).toHaveBeenCalledTimes(valid ? 1 : 0);
      stop();
    }
  });

  it('reports a changing bad value once as a prop-contract issue, spaces scans, and reports a new problem after the gap', async () => {
    const { watchWidgetProps } = await import('../propContractWatch');
    const receiver = new RemoteReceiver();
    const stop = watchWidgetProps(receiver, 'local.wingman.probe', async () => []);
    // The first scan loads the catalog (real I/O), so it runs on real timers; the rest is deterministic on fake ones.
    receiver.connection.mutate([[MUTATION_TYPE_INSERT_CHILD, ROOT_ID, gauge('57.3'), 0]] as never);
    await vi.waitFor(() => expect(reportAppError).toHaveBeenCalledTimes(1), { timeout: 4000 });
    expect(reportAppError.mock.calls[0][1]).toBe('prop-contract');
    expect((reportAppError.mock.calls[0][2] as Error).message).toContain('57.3');

    vi.useFakeTimers();
    for (const v of ['57.4', '57.5', '57.6']) {
      update(receiver, 'value', v);
      await vi.advanceTimersByTimeAsync(3000);
    }
    expect(reportAppError).toHaveBeenCalledTimes(1);

    update(receiver, 'min', 'low');
    await vi.advanceTimersByTimeAsync(300);
    expect(reportAppError).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3000);
    expect(reportAppError).toHaveBeenCalledTimes(2);
    stop();
  });
});
