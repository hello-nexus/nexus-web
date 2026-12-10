import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchHistoryStorage } from './historyStorage';

const authFetchWithStatus = vi.fn();
vi.mock('./service', () => ({ authFetchWithStatus: (...args: unknown[]) => authFetchWithStatus(...args) }));

const jsonResponse = (body: unknown, ok = true) => ({ ok, json: async () => body }) as unknown as Response;

describe('fetchHistoryStorage', () => {
  beforeEach(() => authFetchWithStatus.mockReset());

  it('returns the sizes on success', async () => {
    const data = { retentionDays: 90, choices: [{ days: 7, estimatedBytes: 1024 }] };
    authFetchWithStatus.mockResolvedValue({ response: jsonResponse(data), status: 200 });
    expect(await fetchHistoryStorage()).toEqual({ kind: 'ok', data });
  });

  it('reports unsupported on 404', async () => {
    authFetchWithStatus.mockResolvedValue({ response: jsonResponse(null, false), status: 404 });
    expect(await fetchHistoryStorage()).toEqual({ kind: 'unsupported' });
  });

  it('reports an error when the body shape is wrong', async () => {
    authFetchWithStatus.mockResolvedValue({ response: jsonResponse({ retentionDays: 90 }), status: 200 });
    expect(await fetchHistoryStorage()).toEqual({ kind: 'error' });
  });

  it('reports an error on a network failure', async () => {
    authFetchWithStatus.mockResolvedValue({ response: null, status: 0 });
    expect(await fetchHistoryStorage()).toEqual({ kind: 'error' });
  });
});
