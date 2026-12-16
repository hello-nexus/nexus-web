// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchScanFindings, markScanSeen, resetScanSeenSupport, scanSeenSupported } from './wingmanScan';

const service = vi.hoisted(() => ({ authFetchWithStatus: vi.fn() }));
vi.mock('./service', () => service);

const reply = (body: unknown, status = 200) => ({ response: new Response(JSON.stringify(body), { status }), status });

beforeEach(() => { service.authFetchWithStatus.mockReset(); resetScanSeenSupport(); });

describe('markScanSeen', () => {
  it('posts exactly the keys it is given', async () => {
    service.authFetchWithStatus.mockResolvedValueOnce(reply({ error: false, msg: 'ok' }));
    expect((await markScanSeen(['a', 'b'])).result).toBe('ok');
    expect(service.authFetchWithStatus).toHaveBeenCalledWith('/scan/seen', { method: 'POST', body: { keys: ['a', 'b'] } });
  });

  it('splits more than 500 keys into calls of at most 500', async () => {
    service.authFetchWithStatus.mockResolvedValue(reply({ error: false }));
    const keys = Array.from({ length: 1100 }, (_, n) => `k${n}`);
    expect((await markScanSeen(keys)).result).toBe('ok');
    expect(service.authFetchWithStatus.mock.calls.map(c => c[1].body.keys.length)).toEqual([500, 500, 100]);
  });

  it('remembers a 404 from an older service and never asks again', async () => {
    service.authFetchWithStatus.mockResolvedValue(reply('', 404));
    expect((await markScanSeen(['a'])).result).toBe('unsupported');
    expect(scanSeenSupported()).toBe(false);
    expect((await markScanSeen(['a'])).result).toBe('unsupported');
    expect((await markScanSeen(['a'])).result).toBe('unsupported');
    expect(service.authFetchWithStatus).toHaveBeenCalledTimes(1);
  });

  it('reports a refusal or an unreachable service as failed, and may try again later', async () => {
    service.authFetchWithStatus.mockResolvedValueOnce(reply({ error: true, msg: 'no' })).mockResolvedValueOnce({ response: null, status: 0 }).mockResolvedValueOnce(reply({ error: false }));
    expect((await markScanSeen(['a'])).result).toBe('failed');
    expect((await markScanSeen(['a'])).result).toBe('failed');
    expect(scanSeenSupported()).toBe(true);
    expect((await markScanSeen(['a'])).result).toBe('ok');
  });
});

describe('markScanSeen limits', () => {
  it('never posts a key the service would refuse the whole call for', async () => {
    service.authFetchWithStatus.mockResolvedValue(reply({ error: false }));
    const outcome = await markScanSeen(['ok', 'x'.repeat(513), 'fine']);
    expect(outcome).toEqual({ result: 'ok', unmarked: [] });
    expect(service.authFetchWithStatus.mock.calls[0][1].body.keys).toEqual(['ok', 'fine']);
  });

  it('reports only the batch that failed and those after it, not the batches that succeeded', async () => {
    service.authFetchWithStatus.mockResolvedValueOnce(reply({ error: false })).mockResolvedValueOnce(reply({ error: true })).mockResolvedValue(reply({ error: false }));
    const keys = Array.from({ length: 1100 }, (_, n) => `k${n}`);
    const outcome = await markScanSeen(keys);
    expect(outcome.result).toBe('failed');
    expect(outcome.unmarked).toEqual(keys.slice(500));
  });
});

describe('fetchScanFindings seen fields', () => {
  it('keeps each item\'s unseen flag and leaves it undefined on an older service', async () => {
    service.authFetchWithStatus.mockResolvedValueOnce(reply({ lastScanUtcMs: 5, supported: true, items: [{ key: 'a', unseen: true }] }));
    service.authFetchWithStatus.mockResolvedValueOnce(reply({ lastScanUtcMs: 5, supported: true, items: [{ key: 'a' }] }));
    const newer = await fetchScanFindings();
    const older = await fetchScanFindings();
    expect(newer.kind === 'ok' && newer.data.items[0].unseen).toBe(true);
    expect(older.kind === 'ok' && older.data.items[0].unseen).toBeUndefined();
  });
});
