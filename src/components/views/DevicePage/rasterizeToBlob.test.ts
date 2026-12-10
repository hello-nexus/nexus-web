import { afterEach, describe, expect, it, vi } from 'vitest';

const toSvg = vi.hoisted(() => vi.fn());
vi.mock('html-to-image', () => ({ toSvg }));

import { forceSyncImageDecoding, rasterizeToBlob } from './rasterizeToBlob';

const ASYNC_SVG = 'data:image/svg+xml;charset=utf-8,'
  + encodeURIComponent('<svg><foreignObject><img decoding="async" crossorigin="anonymous" src="data:image/png;base64,AAAA"/></foreignObject></svg>');

describe('forceSyncImageDecoding', () => {
  it('flips every async-decoded image to sync and leaves the rest alone', () => {
    const out = decodeURIComponent(forceSyncImageDecoding(ASYNC_SVG).slice(ASYNC_SVG.indexOf(',') + 1));
    expect(out).toContain('decoding="sync"');
    expect(out).not.toContain('decoding="async"');
    expect(out).toContain('src="data:image/png;base64,AAAA"');
  });
});

describe('rasterizeToBlob', () => {
  const drawn: string[] = [];
  const realCreate = document.createElement.bind(document);

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    drawn.length = 0;
  });

  it('draws the SVG with sync image decoding so WebKit paints canvas stand-ins on the first draw', async () => {
    toSvg.mockResolvedValue(ASYNC_SVG);
    class FakeImage {
      crossOrigin = '';
      src = '';
      decode = vi.fn().mockResolvedValue(undefined);
    }
    vi.stubGlobal('Image', FakeImage);
    const context = { drawImage: vi.fn((img: FakeImage) => { drawn.push(decodeURIComponent(img.src)); }) };
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      const el = realCreate(tag);
      if (tag === 'canvas') {
        Object.assign(el, {
          getContext: () => context,
          toBlob: (cb: (b: Blob | null) => void) => cb(new Blob(['png'], { type: 'image/png' })),
        });
      }
      return el;
    });

    const blob = await rasterizeToBlob(document.body, { width: 10, height: 20 }, { width: 30, height: 60 });

    expect(blob.type).toBe('image/png');
    expect(context.drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 30, 60);
    expect(drawn).toHaveLength(1);
    expect(drawn[0]).toContain('decoding="sync"');
    expect(drawn[0]).not.toContain('decoding="async"');
  });

  it('rejects when the canvas yields no image', async () => {
    toSvg.mockResolvedValue(ASYNC_SVG);
    vi.stubGlobal('Image', class { src = ''; crossOrigin = ''; decode = () => Promise.resolve(); });
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      const el = realCreate(tag);
      if (tag === 'canvas') {
        Object.assign(el, { getContext: () => ({ drawImage: vi.fn() }), toBlob: (cb: (b: Blob | null) => void) => cb(null) });
      }
      return el;
    });
    await expect(rasterizeToBlob(document.body, {}, { width: 1, height: 1 })).rejects.toThrow('no image');
  });
});
