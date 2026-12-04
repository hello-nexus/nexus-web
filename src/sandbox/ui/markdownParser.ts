// A small markdown parser for `ui-markdown`. The source is untrusted (an LLM, an RSS feed, a
// user), so it parses to a plain tree of text, never to HTML: there is no raw-HTML path, no image,
// and a link survives only as https. Every scan is bounded (source length, per-span window, depth,
// block and item counts), so hostile input costs a fixed amount of work.
//
// Supported: paragraphs, headings (1 to 3 levels), flat bullet and numbered lists, **bold**,
// *italic*, `code`, [label](https://url) and a backslash escape. Anything else stays literal text.

import { MAX_MARKDOWN_LENGTH } from './hostHelpers';
import { isExternalHttpsUrl } from './openExternal';

export type Inline =
  | { t: 'text'; v: string }
  | { t: 'strong'; c: Inline[] }
  | { t: 'em'; c: Inline[] }
  | { t: 'code'; v: string }
  | { t: 'link'; href: string; c: Inline[] };

export type Block =
  | { t: 'p'; c: Inline[] }
  | { t: 'h'; level: 1 | 2 | 3; c: Inline[] }
  | { t: 'ul'; items: Inline[][] }
  | { t: 'ol'; start: number; items: Inline[][] };

/** Longest stretch one emphasis, code or link span may cover. */
export const MD_MAX_SPAN = 500;
export const MD_MAX_DEPTH = 3;
export const MD_MAX_BLOCKS = 200;
export const MD_MAX_ITEMS = 300;
export const MD_MAX_URL = 2048;

// Control characters and the bidi overrides that can make a link label read as something else.
// eslint-disable-next-line no-control-regex
const STRIPPED = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g;
const ESCAPABLE = '\\`*[]()#-+.!_';
const isSpace = (c: string | undefined) => c === undefined || c === ' ' || c === '\t';

function safeUrl(raw: string): string | undefined {
  const url = raw.trim();
  if (url.length === 0 || url.length > MD_MAX_URL || /\s/.test(url)) return undefined;
  return isExternalHttpsUrl(url) ? url : undefined;
}

export function parseInline(s: string, depth = 0, inLink = false): Inline[] {
  const out: Inline[] = [];
  let buf = '';
  const flush = () => { if (buf) { out.push({ t: 'text', v: buf }); buf = ''; } };
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    const w = c === '`' || c === '*' || c === '[' ? s.slice(i, i + MD_MAX_SPAN) : '';
    if (c === '\\' && i + 1 < s.length && ESCAPABLE.includes(s[i + 1])) {
      buf += s[i + 1];
      i += 2;
      continue;
    }
    if (c === '`') {
      const end = w.indexOf('`', 1);
      if (end > 1) {
        flush();
        out.push({ t: 'code', v: w.slice(1, end) });
        i += end + 1;
        continue;
      }
    }
    if (c === '*' && depth < MD_MAX_DEPTH) {
      if (w[1] === '*') {
        const end = w.indexOf('**', 2);
        if (end > 2 && !isSpace(w[2]) && !isSpace(w[end - 1])) {
          flush();
          out.push({ t: 'strong', c: parseInline(w.slice(2, end), depth + 1, inLink) });
          i += end + 2;
          continue;
        }
      } else if (!isSpace(w[1])) {
        let end = w.indexOf('*', 1);
        // A `**` inside is not the closer of this italic.
        while (end > 0 && w[end + 1] === '*') end = w.indexOf('*', end + 2);
        if (end > 1 && !isSpace(w[end - 1])) {
          flush();
          out.push({ t: 'em', c: parseInline(w.slice(1, end), depth + 1, inLink) });
          i += end + 1;
          continue;
        }
      }
    }
    if (c === '[' && !inLink && depth < MD_MAX_DEPTH) {
      const close = w.indexOf(']', 1);
      if (close > 1 && w[close + 1] === '(') {
        const end = w.indexOf(')', close + 2);
        if (end > 0) {
          const href = safeUrl(w.slice(close + 2, end));
          const label = parseInline(w.slice(1, close), depth + 1, true);
          flush();
          // An unsafe target keeps its label as plain text instead of becoming a link.
          if (href) out.push({ t: 'link', href, c: label });
          else out.push(...label);
          i += end + 1;
          continue;
        }
      }
    }
    buf += c;
    i++;
  }
  flush();
  return out;
}

const HEADING = /^(#{1,3})[ \t]+(.+)$/;
const BULLET = /^[ \t]*[-*+][ \t]+(.+)$/;
const NUMBERED = /^[ \t]*(\d{1,6})[.)][ \t]+(.+)$/;

export function parseMarkdown(raw: string): Block[] {
  const src = raw.slice(0, MAX_MARKDOWN_LENGTH).replace(STRIPPED, '');
  const blocks: Block[] = [];
  let para: string[] = [];
  let list: { ordered: boolean; start: number; items: Inline[][] } | null = null;
  let items = 0;
  const full = () => blocks.length >= MD_MAX_BLOCKS;
  const flushPara = () => {
    if (para.length && !full()) blocks.push({ t: 'p', c: parseInline(para.join(' ')) });
    para = [];
  };
  const flushList = () => {
    if (list && !full()) blocks.push(list.ordered ? { t: 'ol', start: list.start, items: list.items } : { t: 'ul', items: list.items });
    list = null;
  };
  for (const line of src.split(/\r\n|\r|\n/)) {
    if (full() || items >= MD_MAX_ITEMS) break;
    if (line.trim() === '') { flushPara(); flushList(); continue; }
    const h = HEADING.exec(line.trimEnd());
    if (h) {
      flushPara(); flushList();
      blocks.push({ t: 'h', level: h[1].length as 1 | 2 | 3, c: parseInline(h[2].trim()) });
      continue;
    }
    const b = BULLET.exec(line);
    const n = b ? null : NUMBERED.exec(line);
    if (b || n) {
      flushPara();
      const ordered = !!n;
      if (list && list.ordered !== ordered) flushList();
      if (!list) list = { ordered, start: n ? Number(n[1]) : 1, items: [] };
      list.items.push(parseInline((b ? b[1] : n![2]).trim()));
      items++;
      continue;
    }
    flushList();
    para.push(line.trim());
  }
  flushPara();
  flushList();
  return blocks;
}
