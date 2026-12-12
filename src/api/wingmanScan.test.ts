import { beforeEach, describe, expect, it, vi } from 'vitest';

const fetchMock = vi.hoisted(() => vi.fn());
vi.mock('./service', () => ({ authFetchWithStatus: fetchMock }));

import { deleteScanMark, fetchScanFindings, putScanMark, setScanStartup } from './wingmanScan';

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

  it('reports failure on an error envelope or a failed request', async () => {
    fetchMock.mockResolvedValue(reply(200, { error: true, msg: 'no' }));
    expect(await setScanStartup('k', false)).toBe(false);
    fetchMock.mockResolvedValue(reply(500, {}));
    expect(await setScanStartup('k', false)).toBe(false);
    fetchMock.mockResolvedValue(reply(200, { error: false, msg: '' }));
    expect(await setScanStartup('k', true)).toBe(true);
    expect(fetchMock).toHaveBeenLastCalledWith('/scan/items/k/startup', { method: 'POST', body: { enabled: true } });
  });
});
