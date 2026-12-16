// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchScanFindings, markScanSeen, resetScanSeenSupport, scanSeenSupported } from './wingmanScan';

const service = vi.hoisted(() => ({ authFetchWithStatus: vi.fn() }));
vi.mock('./service', () => service);

const reply = (body: unknown, status = 200) => ({ response: new Response(JSON.stringify(body), { status }), status });

beforeEach(() => { service.authFetchWithStatus.mockReset(); resetScanSeenSupport(); });

describe('markScanSeen', () => {
  it('posts to the seen route with no body', async () => {
    service.authFetchWithStatus.mockResolvedValueOnce(reply({ error: false, msg: 'ok' }));
    expect(await markScanSeen()).toBe('ok');
    expect(service.authFetchWithStatus).toHaveBeenCalledWith('/scan/seen', { method: 'POST' });
  });

  it('remembers a 404 from an older service and never asks again', async () => {
    service.authFetchWithStatus.mockResolvedValue(reply('', 404));
    expect(await markScanSeen()).toBe('unsupported');
    expect(scanSeenSupported()).toBe(false);
    expect(await markScanSeen()).toBe('unsupported');
    expect(await markScanSeen()).toBe('unsupported');
    expect(service.authFetchWithStatus).toHaveBeenCalledTimes(1);
  });

  it('reports a refusal or an unreachable service as failed, and may try again later', async () => {
    service.authFetchWithStatus.mockResolvedValueOnce(reply({ error: true, msg: 'no' })).mockResolvedValueOnce({ response: null, status: 0 }).mockResolvedValueOnce(reply({ error: false }));
    expect(await markScanSeen()).toBe('failed');
    expect(await markScanSeen()).toBe('failed');
    expect(scanSeenSupported()).toBe(true);
    expect(await markScanSeen()).toBe('ok');
  });
});

describe('fetchScanFindings seen fields', () => {
  it('keeps seenUtcMs and leaves it undefined on an older service', async () => {
    service.authFetchWithStatus.mockResolvedValueOnce(reply({ lastScanUtcMs: 5, supported: true, items: [], seenUtcMs: 42 }));
    service.authFetchWithStatus.mockResolvedValueOnce(reply({ lastScanUtcMs: 5, supported: true, items: [] }));
    const newer = await fetchScanFindings();
    const older = await fetchScanFindings();
    expect(newer.kind === 'ok' && newer.data.seenUtcMs).toBe(42);
    expect(older.kind === 'ok' && older.data.seenUtcMs).toBeUndefined();
  });
});
