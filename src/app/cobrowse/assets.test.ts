import { describe, expect, it } from 'vitest';
import type { CbMessage } from '../../assist/shared/cobrowseCodec';
import { createAssetPipeline, findAssetUrls, hashBytes, scrubTokens } from './assets';

const origin = 'http://127.0.0.1:9400';

describe('findAssetUrls', () => {
  it('finds image urls on this origin in attributes, srcset and css, and skips fonts and other origins', () => {
    const json = JSON.stringify([
      { src: `${origin}/assets/a.png?x=1` },
      { srcset: `${origin}/b.png 1x, ${origin}/b2.png 2x` },
      { css: `a{background:url("${origin}/c.svg")} @font-face{src:url(${origin}/f.woff2)}` },
      { blob: `blob:${origin}/9f8e` },
      { cdn: 'https://cdn.example.com/z.png' },
    ]);
    expect(findAssetUrls(json, origin).sort()).toEqual([
      `${origin}/assets/a.png?x=1`, `${origin}/b.png`, `${origin}/b2.png`, `${origin}/c.svg`, `blob:${origin}/9f8e`,
    ].sort());
  });
});

describe('scrubTokens', () => {
  it('empties the session token in image urls and leaves other parameters', () => {
    expect(scrubTokens('"src":"/x.png?a=1&token=SECRET%2Fvalue&b=2"')).toBe('"src":"/x.png?a=1&token=&b=2"');
    expect(scrubTokens('url(/x.png?token=abc)')).toBe('url(/x.png?token=)');
  });
});

describe('asset pipeline', () => {
  const png = () => Promise.resolve(new Response(new Uint8Array([137, 80, 78, 71]), { headers: { 'content-type': 'image/png' } }));

  it('sends each image once, under the scrubbed url, and returns events without the token', async () => {
    const sent: CbMessage[] = [];
    const fetched: string[] = [];
    const pipeline = createAssetPipeline((m) => sent.push(m), ((u: string) => { fetched.push(u); return png(); }) as never);
    const events = [{ data: { src: `${location.origin}/icon.png?token=SECRET` } }];
    const clean = await pipeline.prepare(events);
    await pipeline.prepare(events);
    expect(fetched).toEqual([`${location.origin}/icon.png?token=SECRET`]);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ type: 'asset', mime: 'image/png', url: `${location.origin}/icon.png?token=` });
    expect(JSON.stringify(clean)).not.toContain('SECRET');
    expect(JSON.stringify(sent)).not.toContain('SECRET');
  });

  it('sends nothing for a response that is not an image', async () => {
    const sent: CbMessage[] = [];
    const pipeline = createAssetPipeline((m) => sent.push(m), (() => Promise.resolve(new Response('{}', { headers: { 'content-type': 'application/json' } }))) as never);
    await pipeline.prepare([{ src: `${location.origin}/api` }]);
    expect(sent).toHaveLength(0);
  });
});

describe('hashBytes', () => {
  it('is stable and differs by content', () => {
    expect(hashBytes(new Uint8Array([1, 2, 3]))).toBe(hashBytes(new Uint8Array([1, 2, 3])));
    expect(hashBytes(new Uint8Array([1, 2, 3]))).not.toBe(hashBytes(new Uint8Array([1, 2, 4])));
  });
});
