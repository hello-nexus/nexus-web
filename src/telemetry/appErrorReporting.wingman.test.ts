import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const authFetchWithStatus = vi.fn();
const postService = vi.fn();
vi.mock('../api/service', () => ({
  authFetchWithStatus: (...a: unknown[]) => authFetchWithStatus(...a),
  postService: (...a: unknown[]) => postService(...a),
}));

const listingVersion = vi.hoisted(() => ({ value: '1.0.3' }));
vi.mock('../widgets/marketplaceRegistry', () => ({
  getMarketplaceListing: (id: string) => (id === 'local.wingman.cpu' ? { id, version: listingVersion.value } : undefined),
}));

import { installGlobalErrorReporting, resetErrorReportingForTests } from './errorReporting';
import { reportAppError, resetAppErrorReportingForTests, workerFaultError } from './appErrorReporting';
import { getContractDropped, setRenderCapture } from '../sandbox/renderCapture';

const flush = () => vi.advanceTimersByTimeAsync(6000);

beforeEach(() => {
  vi.useFakeTimers();
  authFetchWithStatus.mockReset();
  authFetchWithStatus.mockResolvedValue({ response: null, status: 204 });
  postService.mockReset();
  postService.mockResolvedValue({ error: false, msg: '' });
  listingVersion.value = '1.0.3';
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

  it('carries the position only for a fault raised in the widget entry', () => {
    reportAppError('local.wingman.cpu', 'worker-error', workerFaultError({ message: 'boom', filename: 'blob:entry', lineno: 12, colno: 4 }, 'blob:entry'));
    expect(postService.mock.calls[0][1]).toMatchObject({ kind: 'worker-error', message: 'boom', line: 12, column: 4 });
    reportAppError('local.wingman.cpu', 'worker-error', workerFaultError({ message: 'other', filename: 'blob:runtime', lineno: 99 }, 'blob:entry'));
    const second = postService.mock.calls[1][1] as Record<string, unknown>;
    expect(second.line).toBeUndefined();
  });

  it('reports the same failure again once the widget version changes', () => {
    reportAppError('local.wingman.cpu', 'boot-error', 'same');
    reportAppError('local.wingman.cpu', 'boot-error', 'same');
    listingVersion.value = '1.0.4';
    reportAppError('local.wingman.cpu', 'boot-error', 'same');
    expect(postService.mock.calls.map(c => (c[1] as { version: string }).version)).toEqual(['1.0.3', '1.0.4']);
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

  it('posts from the render page, which is served under /panel/', () => {
    window.history.pushState({}, '', '/panel/widget-render~local.wingman.cpu~2x2~cap1');
    setRenderCapture('cap1');
    try {
      reportAppError('local.wingman.cpu', 'prop-contract', 'Stack basis expects a string, got 0');
      expect(postService).toHaveBeenCalledTimes(1);
      expect(postService.mock.calls[0][1]).toMatchObject({ kind: 'contract-issue', captureId: 'cap1' });
    } finally {
      setRenderCapture(null);
      window.history.pushState({}, '', '/');
    }
  });

  it('truncates a long message under the intake body limit', () => {
    reportAppError('local.wingman.cpu', 'boot-error', 'é'.repeat(5000));
    const body = postService.mock.calls[0][1] as { message: string };
    expect(new TextEncoder().encode(JSON.stringify(body)).length).toBeLessThan(4096);
  });

  it('counts the contract findings its budget refused, for a render capture only, and never a repeat', () => {
    const before = getContractDropped();
    // Digits are folded out of a fingerprint, so each message differs by a letter.
    const distinct = (i: number) => `finding ${String.fromCharCode(97 + i)}`;
    for (let i = 0; i < 20; i++) reportAppError('local.wingman.cpu', 'prop-contract', distinct(i));
    expect(getContractDropped()).toBe(before);
    setRenderCapture('cap1');
    try {
      reportAppError('local.wingman.cpu', 'prop-contract', distinct(0));
      reportAppError('local.wingman.cpu', 'prop-contract', 'fresh a');
      reportAppError('local.wingman.cpu', 'prop-contract', 'fresh b');
      expect(getContractDropped() - before).toBe(2);
    } finally {
      setRenderCapture(null);
    }
  });
});
