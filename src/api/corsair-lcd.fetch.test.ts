import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { uploadCorsairLcdMedia } from './corsair-lcd';
import { setActiveTransport } from './service';

const fetchMock = vi.fn();

beforeEach(() => {
  localStorage.setItem('nexus_token', 'test-token');
  setActiveTransport('lan');
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  setActiveTransport(null);
});

const reply = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: async () => body } as unknown as Response);

describe('corsair lcd api over fetch', () => {
  it('sends the crop with the media upload, and none when absent', async () => {
    fetchMock.mockImplementation(() => reply({ error: false, msg: '', item: { id: 'a', name: 'a', type: 'static' } }));
    const file = new File(['x'], 'a.png', { type: 'image/png' });
    expect((await uploadCorsairLcdMedia(file, { x: 0, y: 0.25, w: 1, h: 0.5 }))?.id).toBe('a');
    await uploadCorsairLcdMedia(file);
    const withCrop = (fetchMock.mock.calls[0] as [string, RequestInit])[1].body as FormData;
    const without = (fetchMock.mock.calls[1] as [string, RequestInit])[1].body as FormData;
    expect(withCrop.get('crop')).toBe('0.000000,0.250000,1.000000,0.500000');
    expect(without.has('crop')).toBe(false);
  });
});
