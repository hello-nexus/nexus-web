import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const authFetchWithStatus = vi.fn();
const postService = vi.fn();
vi.mock('../api/service', () => ({
  authFetchWithStatus: (...a: unknown[]) => authFetchWithStatus(...a),
  postService: (...a: unknown[]) => postService(...a),
}));

vi.mock('../widgets/marketplaceRegistry', () => ({
  getMarketplaceListing: (id: string) => (id === 'local.wingman.cpu' ? { id, version: '1.0.3' } : undefined),
}));

import { installGlobalErrorReporting, resetErrorReportingForTests } from './errorReporting';
import { reportAppError, resetAppErrorReportingForTests, workerFaultError } from './appErrorReporting';

const flush = () => vi.advanceTimersByTimeAsync(6000);

beforeEach(() => {
  vi.useFakeTimers();
  authFetchWithStatus.mockReset();
  authFetchWithStatus.mockResolvedValue({ response: null, status: 204 });
  postService.mockReset();
  postService.mockResolvedValue({ error: false, msg: '' });
  installGlobalErrorReporting();
});

afterEach(() => {
  resetErrorReportingForTests();
  resetAppErrorReportingForTests();
  vi.useRealTimers();
});

describe('reportAppError for Wingman widgets', () => {
  it('posts to the local intake and never to the cloud report', async () => {
    reportAppError('local.wingman.cpu', 'boot-error', 'UI.Gauge is not a function');
    await flush();
    expect(postService).toHaveBeenCalledTimes(1);
    expect(postService).toHaveBeenCalledWith('/apps-api/wingman/errors/local.wingman.cpu', {
      kind: 'boot-error',
      message: 'UI.Gauge is not a function',
      version: '1.0.3',
    });
    expect(authFetchWithStatus).not.toHaveBeenCalled();
  });

  it('folds host-side paths into a kind the intake accepts', () => {
    reportAppError('local.wingman.cpu', 'render-failed', new Error('bad tree'));
    reportAppError('local.wingman.cpu', 'worker-unresponsive', 'worker unresponsive, restarted');
    const kinds = postService.mock.calls.map(c => (c[1] as { kind: string }).kind);
    expect(kinds).toEqual(['callback-error', 'worker-error']);
  });

  it('carries the line parsed from a worker fault', () => {
    reportAppError('local.wingman.cpu', 'worker-error', workerFaultError({ message: 'boom', filename: 'blob:x/widget.mjs', lineno: 12 }));
    expect(postService.mock.calls[0][1]).toMatchObject({ kind: 'worker-error', message: 'boom', line: 12 });
  });

  it('keeps the cooldown so a repeating failure posts once', () => {
    for (let i = 0; i < 5; i++) reportAppError('local.wingman.cpu', 'unhandled-rejection', 'same failure');
    expect(postService).toHaveBeenCalledTimes(1);
  });

  it('leaves other apps on the cloud report', async () => {
    reportAppError('com.test.app', 'boot-error', 'x');
    await flush();
    expect(postService).not.toHaveBeenCalled();
    expect(authFetchWithStatus).toHaveBeenCalledTimes(1);
  });

  it('does not throw when the intake request fails', () => {
    postService.mockRejectedValue(new Error('offline'));
    expect(() => reportAppError('local.wingman.cpu', 'log-error', 'x')).not.toThrow();
  });

  it('stays silent on a panel surface', () => {
    window.history.pushState({}, '', '/panel/phone');
    try {
      reportAppError('local.wingman.cpu', 'boot-error', 'x');
      expect(postService).not.toHaveBeenCalled();
      expect(authFetchWithStatus).not.toHaveBeenCalled();
    } finally {
      window.history.pushState({}, '', '/');
    }
  });

  it('truncates a long message under the intake body limit', () => {
    reportAppError('local.wingman.cpu', 'boot-error', 'é'.repeat(5000));
    const body = postService.mock.calls[0][1] as { message: string };
    expect(new TextEncoder().encode(JSON.stringify(body)).length).toBeLessThan(4096);
  });
});
