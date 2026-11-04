import { describe, expect, it } from 'vitest';
import { parseInline, parseMarkdown } from './markdown';

describe('parseInline', () => {
  it('splits code, bold, italic and https links out of text', () => {
    expect(parseInline('a `b` **c** *d* [e](https://x.test/p?q=1) f')).toEqual([
      { type: 'text', text: 'a ' },
      { type: 'code', text: 'b' },
      { type: 'text', text: ' ' },
      { type: 'bold', text: 'c' },
      { type: 'text', text: ' ' },
      { type: 'italic', text: 'd' },
      { type: 'text', text: ' ' },
      { type: 'link', text: 'e', href: 'https://x.test/p?q=1' },
      { type: 'text', text: ' f' },
    ]);
  });

  it('leaves non-https link targets as literal text', () => {
    const nodes = parseInline('[x](javascript:alert(1)) [y](http://plain.test)');
    expect(nodes.every((n) => n.type === 'text')).toBe(true);
  });

  it('keeps raw HTML as text', () => {
    expect(parseInline('<b>hi</b>')).toEqual([{ type: 'text', text: '<b>hi</b>' }]);
  });
});

describe('parseMarkdown', () => {
  it('parses headings, paragraphs, lists and fenced code', () => {
    const blocks = parseMarkdown('# Title\n\nline one\nline two\n\n- a\n- b\n\n1. x\n2. y\n\n```\ncode()\n```');
    expect(blocks.map((b) => b.type)).toEqual(['heading', 'paragraph', 'list', 'list', 'code']);
    expect(blocks[2]).toMatchObject({ type: 'list', ordered: false });
    expect((blocks[2] as { items: unknown[] }).items).toHaveLength(2);
    expect(blocks[3]).toMatchObject({ type: 'list', ordered: true });
    expect(blocks[4]).toEqual({ type: 'code', text: 'code()' });
  });

  it('caps heading depth at 3', () => {
    expect(parseMarkdown('###### deep')[0]).toMatchObject({ type: 'heading', level: 3 });
  });

  it('does not parse markup inside a fenced block', () => {
    expect(parseMarkdown('```\n**not bold**\n```')).toEqual([{ type: 'code', text: '**not bold**' }]);
  });

  it('returns nothing for empty input', () => {
    expect(parseMarkdown('')).toEqual([]);
  });
});
