import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const postService = vi.fn();
vi.mock('../api/service', () => ({
  authFetchWithStatus: (...a: unknown[]) => postService(...a),
}));

vi.mock('../widgets/marketplaceRegistry', () => ({
  getMarketplaceListing: (id: string) => (id === 'com.test.app' ? { id, version: '2.3.4' } : id === 'com.test.local' ? { id, version: '0.1.0', origin: 'local' } : undefined),
}));

import { installGlobalErrorReporting, reportError, resetErrorReportingForTests } from './errorReporting';
import { describeDevError, resetDevErrorsForTests } from '../sandbox/devErrors';
import { reportAppError, resetAppErrorReportingForTests, workerFaultError, type AppErrorPath } from './appErrorReporting';

type Item = Record<string, unknown>;
const items = (): Item[] => postService.mock.calls.flatMap((c) => (c[1] as { body: { errors: Item[] } }).body.errors);

beforeEach(() => {
  vi.useFakeTimers();
  postService.mockReset();
  postService.mockResolvedValue({ response: null, status: 204 });
  installGlobalErrorReporting();
});

afterEach(() => {
  resetErrorReportingForTests();
  resetAppErrorReportingForTests();
  vi.useRealTimers();
});

const flush = () => vi.advanceTimersByTimeAsync(6000);

describe('reportAppError for a side-loaded app', () => {
  it('uploads nothing and keeps the message and line for the tile', async () => {
    resetDevErrorsForTests();
    const err = new TypeError('boom');
    err.stack = 'TypeError: boom\n    at render (blob:abc/widget.mjs:42:7)';
    reportAppError('com.test.local', 'render-failed', err);
    await flush();
    expect(items()).toHaveLength(0);
    expect(describeDevError(err)).toEqual({ message: 'boom', line: 42 });
  });
});

describe('reportAppError', () => {
  const paths: AppErrorPath[] = ['worker-error', 'boot-error', 'unhandled-rejection', 'render-failed', 'canvas-error', 'boundary', 'callback-error', 'boot-timeout', 'worker-unresponsive', 'log-error'];

  it.each(paths)('reports a %s once with the app id, version and surface', async (path) => {
    reportAppError('com.test.app', path, new TypeError('x is undefined'));
    await flush();
    const sent = items();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      kind: path === 'log-error' ? 'app-log' : 'app',
      type: 'com.test.app:TypeError',
      message: 'x is undefined',
      app: `com.test.app@2.3.4 desktop ${path}`,
    });
    expect(String(sent[0].context)).toContain(`app=com.test.app@2.3.4 surface=desktop path=${path}`);
  });

  it('tags a panel route as the panel surface and an unlisted app as unknown version', async () => {
    window.history.pushState({}, '', '/panel/abc');
    try {
      reportAppError('com.other.app', 'worker-error', 'boom');
      await flush();
      expect(items()[0].app).toBe('com.other.app@unknown panel worker-error');
    } finally {
      window.history.pushState({}, '', '/');
    }
  });

  it('keeps identical messages from different apps apart', async () => {
    reportAppError('com.test.app', 'log-error', 'same');
    reportAppError('com.other.app', 'log-error', 'same');
    await flush();
    expect(items().map((i) => i.fingerprint)).toHaveLength(2);
    expect(new Set(items().map((i) => i.fingerprint)).size).toBe(2);
  });

  it('reports an app that throws on every tick once, and again after the cooldown', async () => {
    for (let i = 0; i < 2000; i++) {
      reportAppError('com.test.app', 'worker-error', `tick ${i} failed`);
      vi.advanceTimersByTime(50);
    }
    await flush();
    expect(items()).toHaveLength(1);
    expect(items()[0].count).toBe(1);
    await vi.advanceTimersByTimeAsync(11 * 60 * 1000);
    reportAppError('com.test.app', 'worker-error', 'tick 5 failed');
    await flush();
    expect(items()).toHaveLength(2);
  });

  it('caps the distinct reports per app per window at exactly 20', async () => {
    for (let i = 0; i < 60; i++) {
      reportAppError('com.test.app', 'callback-error', `distinct failure ${'x'.repeat(i + 1)}`);
      await vi.advanceTimersByTimeAsync(300);
    }
    await flush();
    expect(items()).toHaveLength(20);
  });

  it('never lets app reports crowd out the host reports', async () => {
    for (let i = 0; i < 200; i++) reportAppError(`com.app.n${'x'.repeat(i + 1)}`, 'worker-error', `failure ${'y'.repeat(i + 1)}`);
    reportError(new Error('host render broke'), 'render');
    await flush();
    await flush();
    expect(items().some((i) => i.kind === 'render' && i.message === 'host render broke')).toBe(true);
  });

  it('keeps the message within 500 characters after causes are appended', async () => {
    const err = new Error('a'.repeat(400), { cause: new Error('b'.repeat(400)) });
    reportAppError('com.test.app', 'boundary', err);
    await flush();
    expect(String(items()[0].message).length).toBeLessThanOrEqual(500);
  });

  it('truncates long messages', async () => {
    reportAppError('com.test.app', 'log-error', 'a'.repeat(5000));
    await flush();
    expect(String(items()[0].message).length).toBeLessThanOrEqual(500);
  });

  it('sends nothing before global reporting is installed', async () => {
    resetErrorReportingForTests();
    reportAppError('com.test.app', 'worker-error', 'boom');
    await flush();
    expect(postService).not.toHaveBeenCalled();
  });
});

describe('workerFaultError', () => {
  it('names a worker that failed to load when the event has no detail', () => {
    const err = workerFaultError({ message: '', filename: '', lineno: 0 });
    expect(err.name).toBe('WorkerError');
    expect(err.message).toMatch(/failed to load/);
    expect(err.stack).not.toContain('undefined');
  });

  it('keeps a real message with its location', () => {
    const err = workerFaultError({ message: 'boom', filename: 'blob:x', lineno: 7 });
    expect(err.message).toBe('boom');
    expect(err.stack).toContain('blob:x:7');
  });
});
