import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { uploadKrakenLcdGif } from './nzxt-kraken';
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

const reply = () => Promise.resolve({ ok: true, status: 200, json: async () => ({ error: false }) } as unknown as Response);

describe('nzxt kraken lcd api over fetch', () => {
  it('puts the crop on the gif upload query, and none when absent', async () => {
    fetchMock.mockImplementation(reply);
    const gif = new Blob(['GIF89a'], { type: 'image/gif' });
    expect(await uploadKrakenLcdGif(gif, { x: 0.1, y: 0.2, w: 0.5, h: 0.5, rotate: 180 })).toBe(true);
    await uploadKrakenLcdGif(gif);
    expect((fetchMock.mock.calls[0] as [string])[0]).toContain('/devices/nzxt-kraken/lcd/gif?crop=0.100000%2C0.200000%2C0.500000%2C0.500000%2C180%2C0');
    expect((fetchMock.mock.calls[1] as [string])[0]).toMatch(/\/devices\/nzxt-kraken\/lcd\/gif$/);
  });
});
