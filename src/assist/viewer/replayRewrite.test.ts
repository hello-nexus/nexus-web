// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { BLANK_URL, normalizeUrl, rewriteAttribute, rewriteCss, rewriteEvent } from './replayRewrite';

const known = new Map([[normalizeUrl('http://127.0.0.1:9400/img/logo.png'), 'blob:local/1']]);
const resolve = (u: string) => known.get(u) ?? `data:,pending-${u.length}`;
const hooks = { resolve };

describe('rewriteCss', () => {
  it('maps known assets, serves fonts locally, and never leaves a customer URL', () => {
    const css =
      '@import url(http://evil.test/x.css); .a{background:url(http://127.0.0.1:9400/img/logo.png)}' +
      '@font-face{src:url("http://127.0.0.1:9400/fonts/Inter.woff2")} .b{background:url(http://cdn.test/p.png)}' +
      '.c{background:url(data:image/png;base64,AAAA)}';
    const out = rewriteCss(css, resolve);
    expect(out).not.toContain('evil.test');
    expect(out).not.toContain('cdn.test');
    expect(out).not.toContain('127.0.0.1');
    expect(out).toContain('url("blob:local/1")');
    expect(out).toContain('url("/fonts/Inter.woff2")');
    expect(out).toContain('url("data:image/png;base64,AAAA")');
    expect(out).toContain('url("data:,pending-');
  });

  it('drops font sources the console cannot load instead of leaving blank data URLs', () => {
    const out = rewriteCss(
      '@font-face{font-family:A;src:url(data:font/woff2;base64,AAAA) format("woff2")}' +
      '@font-face{font-family:B;src:url(http://cdn.test/a.woff2),url("/fonts/B.woff2") format("woff2")}' +
      '.x{background:url(data:image/png;base64,BBBB)}',
      resolve,
    );
    expect(out).not.toContain('font/woff2');
    expect(out).not.toContain('cdn.test');
    expect(out).not.toContain('data:,');
    expect(out).toContain('@font-face{font-family:A;}');
    expect(out).toContain('src:url("/fonts/B.woff2") format("woff2")');
    expect(out).toContain('url("data:image/png;base64,BBBB")');
  });

  it('does not let a path trick reach a font path', () => {
    expect(rewriteCss('a{b:url(http://x.test/fonts/../secret.woff2)}', resolve)).toContain('data:,pending-');
  });
});

describe('rewriteAttribute', () => {
  it('drops handlers, srcdoc, ping, meta refresh and script sources', () => {
    expect(rewriteAttribute('img', 'onerror', 'alert(1)', resolve)).toBeNull();
    expect(rewriteAttribute('iframe', 'srcdoc', '<script>1</script>', resolve)).toBeNull();
    expect(rewriteAttribute('a', 'ping', 'http://x.test', resolve)).toBeNull();
    expect(rewriteAttribute('meta', 'http-equiv', 'refresh', resolve)).toBeNull();
    expect(rewriteAttribute('script', 'src', 'http://x.test/a.js', resolve)).toBeNull();
  });

  it('neutralizes javascript: URLs and form targets', () => {
    expect(rewriteAttribute('a', 'href', 'javascript:alert(1)', resolve)).toBe(BLANK_URL);
    expect(rewriteAttribute('form', 'action', 'http://x.test/post', resolve)).toBe(BLANK_URL);
    expect(rewriteAttribute('link', 'href', 'http://x.test/a.css', resolve)).toBeNull();
    expect(rewriteAttribute('base', 'href', 'http://x.test/', resolve)).toBeNull();
    expect(rewriteAttribute('', 'href', 'http://x.test/a.css', resolve)).toBe(BLANK_URL);
  });

  it('maps img src and srcset', () => {
    expect(rewriteAttribute('img', 'src', 'http://127.0.0.1:9400/img/logo.png', resolve)).toBe('blob:local/1');
    const set = rewriteAttribute('img', 'srcset', 'http://127.0.0.1:9400/img/logo.png 1x, http://127.0.0.1:9400/img/b.png 2x', resolve);
    expect(set).toMatch(/^blob:local\/1 1x, data:,pending-\d+ 2x$/);
  });

  it('rewrites the inlined stylesheet text of a link', () => {
    const out = rewriteAttribute('link', '_cssText', 'a{background:url(http://127.0.0.1:9400/img/logo.png)}', resolve);
    expect(out).toBe('a{background:url("blob:local/1")}');
  });

  it('keeps fragment references', () => {
    expect(rewriteAttribute('use', 'href', '#icon', resolve)).toBe('#icon');
  });
});

describe('rewriteEvent', () => {
  it('rewrites a full snapshot tree', () => {
    const ev = {
      type: 2,
      data: {
        node: {
          type: 0, id: 1,
          childNodes: [
            {
              type: 2, id: 2, tagName: 'img',
              attributes: { src: 'http://127.0.0.1:9400/img/late.png', onerror: 'x()', 'data-assist-no-rep': '' },
              childNodes: [],
            },
            { type: 2, id: 3, tagName: 'style', attributes: {}, childNodes: [
              { type: 3, id: 4, isStyle: true, textContent: '.a{background:url(http://127.0.0.1:9400/img/late.png)}' },
            ] },
          ],
        },
      },
    };
    rewriteEvent(ev, hooks);
    const json = JSON.stringify(ev);
    expect(json).not.toContain('127.0.0.1');
    expect(json).not.toContain('onerror');
    expect(json).toContain('"data-assist-no-rep":""');
  });

  it('rewrites mutation adds, attribute changes and style maps', () => {
    const ev = {
      type: 3,
      data: {
        source: 0,
        adds: [{ parentId: 1, nextId: null, node: { type: 2, id: 9, tagName: 'div', attributes: { onclick: 'x()', style: 'background:url(http://x.test/a.png)' }, childNodes: [] } }],
        attributes: [{ id: 9, attributes: { onmouseover: 'x()', style: { 'background-image': 'url(http://x.test/b.png)' } } }],
        texts: [], removes: [],
      },
    };
    rewriteEvent(ev, hooks);
    const json = JSON.stringify(ev);
    expect(json).not.toContain('x.test');
    expect(json).not.toContain('onclick');
    expect(json).not.toContain('onmouseover');
  });

  it('rewrites stylesheet rule events', () => {
    const ev = { type: 3, data: { source: 8, id: 5, adds: [{ rule: '.a{background:url(http://x.test/a.png)}' }] } };
    rewriteEvent(ev, hooks);
    expect(JSON.stringify(ev)).not.toContain('x.test');
  });

  it('leaves unrelated events alone', () => {
    const ev = { type: 3, data: { source: 1, positions: [{ x: 1, y: 2, id: 3, timeOffset: 0 }] } };
    const copy = JSON.parse(JSON.stringify(ev));
    rewriteEvent(ev, hooks);
    expect(ev).toEqual(copy);
  });
});

describe('rewrite gaps', () => {
  it('catches an escaped url( and a bare image-set string', () => {
    const out = rewriteCss('.a{background:u\\72l(http://cdn.test/a.png)} .b{background:image-set("http://cdn.test/b.png" 1x, "http://cdn.test/c.png" 2x)} @\\69mport "http://evil.test/x.css";', resolve);
    expect(out).not.toContain('cdn.test');
    expect(out).not.toContain('evil.test');
    expect(out).toContain('image-set("data:,pending-');
  });

  it('leaves a url() inside image-set to resolve exactly once', () => {
    const out = rewriteCss('.a{background:image-set(url(http://127.0.0.1:9400/img/logo.png) 1x)}', resolve);
    expect(out).toContain('url("blob:local/1")');
  });

  it('applies the per-tag rules to attribute mutations using the node tag', () => {
    const tags = new Map([[7, 'LINK'], [8, 'META'], [9, 'A']]);
    const event = {
      type: 3,
      data: {
        source: 0,
        attributes: [
          { id: 7, attributes: { href: 'http://evil.test/x.css' } },
          { id: 8, attributes: { 'http-equiv': 'refresh' } },
          { id: 9, attributes: { href: 'http://cdn.test/page' } },
          { id: 99, attributes: { href: 'http://evil.test/y' } },
        ],
      },
    };
    rewriteEvent(event, { resolve, tagOf: (id) => tags.get(id) });
    const [link, meta, anchor, unknown] = event.data.attributes as Array<{ attributes: Record<string, string> }>;
    expect('href' in link.attributes).toBe(false);
    expect('http-equiv' in meta.attributes).toBe(false);
    expect(anchor.attributes.href).toContain('data:,pending-');
    expect(unknown.attributes.href).toBe(BLANK_URL);
  });
});
