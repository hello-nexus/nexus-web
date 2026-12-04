// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { parseMarkdown, parseInline, MD_MAX_BLOCKS, MD_MAX_ITEMS, MD_MAX_URL, type Inline } from '../ui/markdownParser';
import { MAX_MARKDOWN_LENGTH } from '../ui/hostHelpers';

const text = (v: string): Inline => ({ t: 'text', v });
/** Every inline node reachable from a tree, to assert no forbidden kind exists. */
function walk(nodes: Inline[], out: Inline[] = []): Inline[] {
  for (const n of nodes) {
    out.push(n);
    if ('c' in n) walk(n.c, out);
  }
  return out;
}
const allInlines = (src: string) => parseMarkdown(src).flatMap((b) => ('items' in b ? b.items.flatMap((i) => walk(i)) : walk(b.c)));

describe('blocks', () => {
  it('splits paragraphs on blank lines and joins soft-wrapped lines', () => {
    expect(parseMarkdown('one\ntwo\n\nthree')).toEqual([
      { t: 'p', c: [text('one two')] },
      { t: 'p', c: [text('three')] },
    ]);
  });
  it('reads headings of one to three levels and leaves four as text', () => {
    const b = parseMarkdown('# A\n## B\n### C\n#### D');
    expect(b.map((x) => (x.t === 'h' ? x.level : x.t))).toEqual([1, 2, 3, 'p']);
    expect(b[3]).toEqual({ t: 'p', c: [text('#### D')] });
  });
  it('needs a space after the hashes', () => {
    expect(parseMarkdown('#nospace')).toEqual([{ t: 'p', c: [text('#nospace')] }]);
  });
  it('reads bullet lists with any of the three markers', () => {
    const b = parseMarkdown('- a\n* b\n+ c');
    expect(b).toEqual([{ t: 'ul', items: [[text('a')], [text('b')], [text('c')]] }]);
  });
  it('reads numbered lists and keeps the first number', () => {
    expect(parseMarkdown('3. x\n4. y')).toEqual([{ t: 'ol', start: 3, items: [[text('x')], [text('y')]] }]);
    expect(parseMarkdown('1) x')).toEqual([{ t: 'ol', start: 1, items: [[text('x')]] }]);
  });
  it('starts a new list when the kind changes, and ends one at a paragraph line', () => {
    const b = parseMarkdown('- a\n1. b\nplain');
    expect(b.map((x) => x.t)).toEqual(['ul', 'ol', 'p']);
  });
  it('treats an italic at line start as text, not a bullet', () => {
    expect(parseMarkdown('*word* here')[0].t).toBe('p');
  });
  it('returns nothing for empty or blank input', () => {
    expect(parseMarkdown('')).toEqual([]);
    expect(parseMarkdown('  \n\n \t')).toEqual([]);
  });
});

describe('inline', () => {
  it('reads bold, italic and code', () => {
    expect(parseInline('a **b** *c* `d`')).toEqual([
      text('a '), { t: 'strong', c: [text('b')] }, text(' '), { t: 'em', c: [text('c')] }, text(' '), { t: 'code', v: 'd' },
    ]);
  });
  it('nests italic in bold and stops at the depth cap without overflowing', () => {
    expect(parseInline('**a *b* c**')).toEqual([{ t: 'strong', c: [text('a '), { t: 'em', c: [text('b')] }, text(' c')] }]);
    const deep = '**'.repeat(200) + 'x' + '**'.repeat(200);
    expect(() => parseInline(deep)).not.toThrow();
  });
  it('keeps code content literal', () => {
    expect(parseInline('`**not bold** [x](https://a.b)`')).toEqual([{ t: 'code', v: '**not bold** [x](https://a.b)' }]);
  });
  it('leaves unmatched markers as text', () => {
    expect(parseInline('2 * 3 = 6')).toEqual([text('2 * 3 = 6')]);
    expect(parseInline('**open')).toEqual([text('**open')]);
    expect(parseInline('`open')).toEqual([text('`open')]);
    expect(parseInline('[open](https://a.b')).toEqual([text('[open](https://a.b')]);
  });
  it('does not take a marker that wraps whitespace', () => {
    expect(parseInline('** a **')).toEqual([text('** a **')]);
  });
  it('honors a backslash escape', () => {
    expect(parseInline('\\*not italic\\*')).toEqual([text('*not italic*')]);
  });
});

describe('links', () => {
  it('keeps an https link with its label', () => {
    expect(parseInline('[docs](https://example.com/a?b=1)')).toEqual([{ t: 'link', href: 'https://example.com/a?b=1', c: [text('docs')] }]);
  });
  it('allows emphasis in a label but no link inside a link', () => {
    const n = parseInline('[**hi** [x](https://in.ner)](https://out.er)');
    const links = walk(n).filter((x) => x.t === 'link');
    expect(links).toHaveLength(1);
  });
  it.each([
    'javascript:void0', 'JaVaScRiPt:void0', 'data:text/html,x', 'http://example.com', '//example.com',
    '/relative', 'ftp://example.com', 'https://', 'https:///nohost', 'vbscript:x', 'file:///etc/passwd',
    'https://exa mple.com', 'https://example.com/\nx',
  ])('drops the link for %s but keeps the label as text', (url) => {
    const n = parseInline(`[label](${url})`);
    expect(walk(n).some((x) => x.t === 'link')).toBe(false);
    expect(walk(n).map((x) => (x.t === 'text' ? x.v : '')).join('')).toBe('label');
  });
  it('rejects a URL over the length cap', () => {
    const url = `https://a.b/${'x'.repeat(MD_MAX_URL)}`;
    expect(walk(parseInline(`[l](${url})`)).some((x) => x.t === 'link')).toBe(false);
  });
  it('never produces an image or any node but the five kinds', () => {
    const kinds = new Set(allInlines('![alt](https://a.b/c.png) <img src=x onerror=alert(1)> **b**').map((x) => x.t));
    for (const k of kinds) expect(['text', 'strong', 'em', 'code', 'link']).toContain(k);
  });
});

describe('hostile input', () => {
  it('keeps raw HTML as literal text', () => {
    const b = parseMarkdown('<script>alert(1)</script>\n<b onclick="x">hi</b>');
    expect(JSON.stringify(b)).toContain('<script>alert(1)</script>');
    expect(b.every((x) => x.t === 'p')).toBe(true);
  });
  it('drops the source past the length cap', () => {
    const b = parseMarkdown('a'.repeat(MAX_MARKDOWN_LENGTH * 3));
    expect(b).toHaveLength(1);
    const first = b[0];
    const len = first.t === 'p' ? (first.c[0] as { v: string }).v.length : 0;
    expect(len).toBe(MAX_MARKDOWN_LENGTH);
  });
  it('caps blocks and list items', () => {
    expect(parseMarkdown(Array.from({ length: MD_MAX_BLOCKS * 3 }, (_, i) => `# h${i}`).join('\n')).length).toBeLessThanOrEqual(MD_MAX_BLOCKS);
    const list = parseMarkdown(Array.from({ length: MD_MAX_ITEMS * 3 }, (_, i) => `- i${i}`).join('\n'));
    const count = list.reduce((n, b) => n + ('items' in b ? b.items.length : 0), 0);
    expect(count).toBeLessThanOrEqual(MD_MAX_ITEMS);
  });
  it.each([
    ['stars', '*'.repeat(MAX_MARKDOWN_LENGTH)],
    ['double stars', '**a'.repeat(MAX_MARKDOWN_LENGTH / 3)],
    ['open brackets', '['.repeat(MAX_MARKDOWN_LENGTH)],
    ['half links', '[a](h'.repeat(MAX_MARKDOWN_LENGTH / 5)],
    ['backticks', '`'.repeat(MAX_MARKDOWN_LENGTH)],
    ['alternating', '*a**b*'.repeat(MAX_MARKDOWN_LENGTH / 6)],
    ['spaces after bullet', '-' + ' '.repeat(MAX_MARKDOWN_LENGTH - 1)],
    ['escapes', '\\'.repeat(MAX_MARKDOWN_LENGTH)],
  ])('parses %s in bounded time', (_name, src) => {
    const t0 = performance.now();
    parseMarkdown(src);
    expect(performance.now() - t0).toBeLessThan(1500);
  });
  it('removes control characters and bidi overrides', () => {
    const b = parseMarkdown('a\u0000b‮c⁦d\u007Fe');
    expect(b).toEqual([{ t: 'p', c: [text('abcde')] }]);
  });
  it('tolerates a non-string input at the host boundary by being given the empty string', () => {
    expect(parseMarkdown('')).toEqual([]);
  });
});
