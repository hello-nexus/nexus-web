import { beforeEach, describe, expect, it, vi } from 'vitest';

const fetchMock = vi.hoisted(() => vi.fn());
vi.mock('./service', () => ({ authFetchWithStatus: fetchMock }));

import { deleteScanMark, fetchScanFindings, fetchScanStatus, putScanMark, runScan, setScanStartup, startCleanup, uninstallScanItem } from './wingmanScan';

const reply = (status: number, body?: unknown) =>
  ({ response: { ok: status >= 200 && status < 300, status, json: async () => body } as Response, status });

beforeEach(() => fetchMock.mockReset());

describe('fetchScanFindings', () => {
  it('reads the findings and fills what an older payload leaves out', async () => {
    fetchMock.mockResolvedValue(reply(200, { lastScanUtcMs: 5, items: [{ key: 'a' }] }));
    expect(await fetchScanFindings()).toEqual({ kind: 'ok', data: { lastScanUtcMs: 5, supported: true, items: [{ key: 'a' }], changes: [], firstScan: { completedUtcMs: 0, reviewed: false }, reclaimed: { memMb: 0, diskMb: 0, startupItems: 0, sinceUtcMs: 0 } } });
  });

  it('reads a 404 as a service that predates Scan, and any other failure as failed', async () => {
    fetchMock.mockResolvedValue(reply(404));
    expect(await fetchScanFindings()).toEqual({ kind: 'unavailable' });
    fetchMock.mockResolvedValue(reply(500));
    expect(await fetchScanFindings()).toEqual({ kind: 'failed' });
    fetchMock.mockResolvedValue({ response: null, status: 0 });
    expect(await fetchScanFindings()).toEqual({ kind: 'failed' });
  });

  it('carries supported:false through for a system the scan does not cover', async () => {
    fetchMock.mockResolvedValue(reply(200, { lastScanUtcMs: 0, supported: false, items: [], changes: [] }));
    expect(await fetchScanFindings()).toMatchObject({ kind: 'ok', data: { supported: false } });
  });
});

describe('scan writes', () => {
  it('encodes the item key into the route and sends the mark and its note', async () => {
    fetchMock.mockResolvedValue(reply(200, { error: false, msg: '' }));
    expect(await putScanMark('hikvision|hikcentral lite', 'ignored', 'x')).toBe(true);
    expect(fetchMock).toHaveBeenLastCalledWith('/scan/marks/hikvision%7Chikcentral%20lite', { method: 'PUT', body: { mark: 'ignored', note: 'x' } });
    await putScanMark('k', 'known');
    expect(fetchMock).toHaveBeenLastCalledWith('/scan/marks/k', { method: 'PUT', body: { mark: 'known' } });
    await deleteScanMark('k');
    expect(fetchMock).toHaveBeenLastCalledWith('/scan/marks/k', { method: 'DELETE', body: undefined });
  });

  it('reports failure with the service code on a refusal, and ok otherwise', async () => {
    fetchMock.mockResolvedValue(reply(400, { error: true, msg: 'no', code: 'uninstaller-running' }));
    expect(await uninstallScanItem('k')).toEqual({ ok: false, code: 'uninstaller-running' });
    fetchMock.mockResolvedValue(reply(500, {}));
    expect(await setScanStartup('k', false)).toEqual({ ok: false, code: undefined });
    fetchMock.mockResolvedValue({ response: null, status: 0 });
    expect(await setScanStartup('k', false)).toEqual({ ok: false });
    fetchMock.mockResolvedValue(reply(200, { error: false, msg: '' }));
    expect(await setScanStartup('k', true)).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenLastCalledWith('/scan/items/k/startup', { method: 'POST', body: { enabled: true } });
  });

  it('starts a batch and passes the restore-point flag only when asked', async () => {
    fetchMock.mockResolvedValue(reply(200, { error: false, jobId: 'j1' }));
    expect(await startCleanup([{ key: 'k', action: 'uninstall' }])).toEqual({ jobId: 'j1' });
    expect(fetchMock).toHaveBeenLastCalledWith('/scan/cleanup', { method: 'POST', body: { actions: [{ key: 'k', action: 'uninstall' }] } });
    await startCleanup([{ key: 'k', action: 'uninstall' }], true);
    expect(fetchMock).toHaveBeenLastCalledWith('/scan/cleanup', { method: 'POST', body: { actions: [{ key: 'k', action: 'uninstall' }], continueWithoutRestorePoint: true } });
    fetchMock.mockResolvedValue(reply(400, { error: true, msg: 'x', code: 'cleanup-running' }));
    expect(await startCleanup([{ key: 'k', action: 'stop' }])).toEqual({ jobId: null, code: 'cleanup-running' });
  });
});

describe('fetchScanStatus', () => {
  it('reads running and progress, and marks a missing route or an unsupported system as unavailable', async () => {
    fetchMock.mockResolvedValue(reply(200, { running: true, progress: 0.5, supported: true }));
    expect(await fetchScanStatus()).toEqual({ running: true, progress: 0.5 });
    fetchMock.mockResolvedValue(reply(404));
    expect(await fetchScanStatus()).toEqual({ running: false, unavailable: true });
    fetchMock.mockResolvedValue(reply(200, { running: false, supported: false }));
    expect(await fetchScanStatus()).toEqual({ running: false, unavailable: true });
    fetchMock.mockResolvedValue(reply(500));
    expect(await fetchScanStatus()).toBeNull();
  });
});

describe('runScan', () => {
  it('counts a started scan as started, a scan already running (started=false with its id) as followed, and started=false with no id as not started', async () => {
    fetchMock.mockResolvedValue(reply(200, { error: false, started: true }));
    expect(await runScan()).toBe(true);
    fetchMock.mockResolvedValue(reply(200, { error: false }));
    expect(await runScan()).toBe(true);
    fetchMock.mockResolvedValue(reply(200, { error: false, scanId: 'running-1', started: false }));
    expect(await runScan()).toBe(true);
    fetchMock.mockResolvedValue(reply(200, { error: false, scanId: '', started: false }));
    expect(await runScan()).toBe(false);
    fetchMock.mockResolvedValue(reply(200, { error: false, started: false }));
    expect(await runScan()).toBe(false);
    fetchMock.mockResolvedValue(reply(500));
    expect(await runScan()).toBe(false);
  });
});
