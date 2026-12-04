import { beforeEach, describe, expect, it, vi } from 'vitest';

const fetchMock = vi.fn();
vi.mock('./service', () => ({
  authFetchWithStatus: (...args: unknown[]) => fetchMock(...args),
  fetchService: vi.fn(),
}));

import { recoverFirmware, recoverFirmwareAgain } from './firmwareRecovery';

function reply(status: number, body: unknown) {
  return { response: new Response(JSON.stringify(body), { status }), status };
}

beforeEach(() => fetchMock.mockReset());

describe('recover requests', () => {
  it('posts the pick to recover and to recover-again', async () => {
    fetchMock.mockResolvedValue(reply(200, { started: true }));
    expect(await recoverFirmware('np50', '2.0.5.1')).toEqual({ started: true });
    expect(fetchMock).toHaveBeenLastCalledWith('/devices/firmware/recover', { method: 'POST', body: { deviceType: 'np50', version: '2.0.5.1' } });
    await recoverFirmwareAgain('smarthub', '1.0.2');
    expect(fetchMock).toHaveBeenLastCalledWith('/devices/firmware/recover-again', { method: 'POST', body: { deviceType: 'smarthub', version: '1.0.2' } });
  });

  it('keeps the reason code from a 409 refusal', async () => {
    fetchMock.mockResolvedValue(reply(409, { error: true, msg: 'Another flash is running', reason: 'busy' }));
    expect(await recoverFirmwareAgain('smarthub', '1.0.2')).toEqual({ started: false, error: true, msg: 'Another flash is running', reason: 'busy' });
  });

  it('reports a refusal with no usable body as not started, without a reason', async () => {
    fetchMock.mockResolvedValue({ response: new Response('boom', { status: 500 }), status: 500 });
    expect(await recoverFirmware('np50', '1')).toMatchObject({ started: false, reason: undefined });
  });

  it('returns null when the request got no answer', async () => {
    fetchMock.mockResolvedValue({ response: null, status: 0 });
    expect(await recoverFirmware('np50', '1')).toBeNull();
  });
});
