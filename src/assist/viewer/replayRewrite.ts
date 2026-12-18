// Makes the customer's recorded document safe to rebuild on the rep's side.
// Nothing in a rebuilt document may reach the network or run code: references
// to the customer's origin become local blob: URLs (from asset messages) or an
// inert placeholder until the asset arrives, script-bearing attributes are
// dropped, and the frame's sandbox and the console CSP stay as the backstop.

export const BLANK_URL = 'data:,';

/**
 * Returns the local replacement for a normalized customer URL: a blob: URL once
 * the asset arrived, otherwise an inert placeholder the host swaps in later.
 */
export type UrlResolver = (url: string) => string;

export interface RewriteHooks {
  resolve: UrlResolver;
  /** Tag name of a node the replayer already holds, for attribute mutations that name only an id. */
  tagOf?: (id: number) => string | undefined;
  /** Called with the id of the node whose content is about to be rewritten (-1 for none). */
  at?: (id: number) => void;
}

const FONT_PATH_RE = /^\/fonts\/[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*\.(?:woff2?|ttf|otf)$/i;

export function normalizeUrl(raw: string): string {
  try {
    return new URL(raw).href;
  } catch {
    return raw;
  }
}

function localFontPath(url: string): string | null {
  try {
    const { pathname } = new URL(url, 'http://assist.invalid');
    return FONT_PATH_RE.test(pathname) && !pathname.includes('..') ? pathname : null;
  } catch {
    return null;
  }
}

function safeUrl(raw: string, resolve: UrlResolver): string {
  const url = raw.trim();
  if (url === '' || url.startsWith('#') || /^data:/i.test(url)) return raw;
  if (/^(?:javascript|vbscript):/i.test(url)) return BLANK_URL;
  return localFontPath(url) ?? resolve(normalizeUrl(url));
}

// CSS lets any letter of an identifier be written as a hex escape (u\72l( is url( ), so the
// patterns below accept each letter either way. Letters a-f cannot take a bare backslash.
function cssIdent(word: string): string {
  return Array.from(word).map((ch) => {
    if (!/[a-z]/i.test(ch)) return ch === '-' ? '(?:-|\\\\2[dD]\\s?)' : ch;
    const hex = ch.toLowerCase().charCodeAt(0).toString(16) + '|' + ch.toUpperCase().charCodeAt(0).toString(16);
    const bare = /[a-f]/i.test(ch) ? `[${ch.toLowerCase()}${ch.toUpperCase()}]` : `\\\\?[${ch.toLowerCase()}${ch.toUpperCase()}]`;
    return `(?:${bare}|\\\\0{0,4}(?:${hex})\\s?)`;
  }).join('');
}

const CSS_URL_RE = new RegExp(`${cssIdent('url')}\\(\\s*(?:"([^"]*)"|'([^']*)'|([^)'"\\s][^)]*?))\\s*\\)`, 'gi');
const CSS_IMPORT_RE = new RegExp(`@${cssIdent('import')}\\s+(?:${cssIdent('url')}\\([^)]*\\)|"[^"]*"|'[^']*')[^;]*;?`, 'gi');
const CSS_IMAGE_SET_RE = new RegExp(`${cssIdent('image-set')}\\(([^)]*)\\)`, 'gi');
const CSS_HAS_URLISH_RE = new RegExp(`${cssIdent('url')}\\(|@${cssIdent('import')}|${cssIdent('image-set')}\\(`, 'i');

/** True when the text holds anything rewriteCss would act on. */
export function mentionsCssUrl(css: string): boolean {
  return CSS_HAS_URLISH_RE.test(css);
}

const FONT_FACE_RE = /@font-face\s*\{(?:"[^"]*"|'[^']*'|[^}"'])*\}/gi;
const FONT_SRC_RE = /(^|[;{\s])src\s*:((?:"[^"]*"|'[^']*'|\([^)]*\)|[^;}"'(])*)/gi;
const FONT_ENTRY_RE = new RegExp(`${cssIdent('url')}\\(\\s*(?:"([^"]*)"|'([^']*)'|([^)'"\\s][^)]*?))\\s*\\)((?:\\s*(?:format|tech)\\([^)]*\\))*)`, 'gi');
const DROPPED = '\u0000';

// The console's font-src is 'self', so any other font source only logs a CSP error; it is dropped here.
function keepLocalFonts(css: string): string {
  return css.replace(FONT_FACE_RE, (block) => block.replace(FONT_SRC_RE, (_decl, lead: string, value: string) => {
    const kept = value
      .replace(FONT_ENTRY_RE, (_m, dq, sq, bare, tail: string) => {
        const path = localFontPath(String(dq ?? sq ?? bare ?? '').trim());
        return path ? `url("${path}")${tail}` : DROPPED;
      })
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part !== '' && part !== DROPPED);
    return kept.length > 0 ? `${lead}src:${kept.join(', ')}` : lead;
  }));
}

export function rewriteCss(css: string, resolve: UrlResolver): string {
  return keepLocalFonts(css)
    .replace(CSS_IMPORT_RE, '')
    // image-set takes bare strings as well as url(); only a candidate's leading string is a URL.
    .replace(CSS_IMAGE_SET_RE, (_m, body: string) => {
      const out = body.replace(/(^|,\s*)(?:"([^"]*)"|'([^']*)')/g, (_s, lead: string, dq?: string, sq?: string) => (
        `${lead}"${safeUrl((dq ?? sq ?? '') as string, resolve).replace(/"/g, '%22')}"`
      ));
      return `image-set(${out})`;
    })
    .replace(CSS_URL_RE, (_m, dq, sq, bare) => {
      const raw = (dq ?? sq ?? bare ?? '') as string;
      return `url("${safeUrl(raw, resolve).replace(/"/g, '%22')}")`;
    });
}

function rewriteSrcset(value: string, resolve: UrlResolver): string {
  return value
    .split(/,\s+/)
    .map((candidate) => {
      const [url, ...descriptor] = candidate.trim().split(/\s+/);
      return url ? [safeUrl(url, resolve), ...descriptor].join(' ') : '';
    })
    .filter(Boolean)
    .join(', ');
}

const URL_ATTRS = new Set(['src', 'poster', 'background', 'data', 'action', 'formaction', 'xlink:href', 'href']);

/** Returns null when the attribute must be dropped. */
export function rewriteAttribute(tag: string, name: string, value: string, resolve: UrlResolver): string | null {
  const lower = name.toLowerCase();
  const t = tag.toLowerCase();
  if (lower.startsWith('on') || lower === 'srcdoc' || lower === 'ping') return null;
  // An attribute mutation names no tag, so an unknown tag is treated as the riskiest one.
  const unknown = t === '';
  if ((t === 'meta' || unknown) && lower === 'http-equiv') return null;
  if (unknown && lower === 'integrity') return null;
  if (t === 'script' && (lower === 'src' || lower === 'integrity')) return null;
  // rrweb carries an inlined stylesheet as the link's _cssText and rebuilds it as a style element.
  if (lower === 'style' || lower === '_csstext') return rewriteCss(value, resolve);
  if (lower === 'srcset' || lower === 'imagesrcset') return rewriteSrcset(value, resolve);
  if (URL_ATTRS.has(lower)) {
    // A blank link href still triggers a preload the console CSP refuses, so the attribute goes.
    if (lower === 'href' && (t === 'link' || t === 'base')) return null;
    if (lower === 'href' && unknown) return BLANK_URL;
    if (lower === 'action' || lower === 'formaction' || lower === 'data') return BLANK_URL;
    return safeUrl(value, resolve);
  }
  return value;
}

type Json = Record<string, unknown>;

const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

function rewriteAttributeMap(tag: string, attrs: Json, hooks: RewriteHooks): void {
  for (const name of Object.keys(attrs)) {
    const value = attrs[name];
    if (typeof value === 'string') {
      const out = rewriteAttribute(tag, name, value, hooks.resolve);
      if (out === null) delete attrs[name];
      else attrs[name] = out;
    } else if (isObj(value) && name.toLowerCase() === 'style') {
      // Mutation records carry style as a property map.
      for (const prop of Object.keys(value)) {
        const v = value[prop];
        if (typeof v === 'string') value[prop] = rewriteCss(v, hooks.resolve);
      }
    } else if (name.toLowerCase().startsWith('on')) {
      delete attrs[name];
    }
  }
}

function rewriteNode(node: unknown, hooks: RewriteHooks, tags: Map<number, string>): void {
  if (!isObj(node)) return;
  hooks.at?.(typeof node.id === 'number' ? node.id : -1);
  if (node.type === 2 && typeof node.tagName === 'string' && isObj(node.attributes)) {
    if (typeof node.id === 'number') tags.set(node.id, node.tagName);
    rewriteAttributeMap(node.tagName, node.attributes, hooks);
  } else if (node.type === 3 && node.isStyle === true && typeof node.textContent === 'string') {
    node.textContent = rewriteCss(node.textContent, hooks.resolve);
  }
  if (Array.isArray(node.childNodes)) for (const child of node.childNodes) rewriteNode(child, hooks, tags);
}

function rewriteRuleList(list: unknown, hooks: RewriteHooks): void {
  if (!Array.isArray(list)) return;
  for (const item of list) {
    if (isObj(item) && typeof item.rule === 'string') item.rule = rewriteCss(item.rule, hooks.resolve);
  }
}

/** Rewrites one rrweb event in place and returns it. */
export function rewriteEvent<T>(event: T, hooks: RewriteHooks): T {
  const e = event as unknown as Json;
  const data = e.data;
  if (!isObj(data)) return event;
  const tags = new Map<number, string>();
  if (e.type === 2) {
    rewriteNode(data.node, hooks, tags);
    return event;
  }
  if (e.type !== 3) return event;
  hooks.at?.(-1);
  switch (data.source) {
    case 0: {
      if (Array.isArray(data.adds)) for (const add of data.adds) if (isObj(add)) rewriteNode(add.node, hooks, tags);
      if (Array.isArray(data.attributes)) {
        for (const change of data.attributes) {
          if (!isObj(change) || !isObj(change.attributes)) continue;
          const id = typeof change.id === 'number' ? change.id : -1;
          hooks.at?.(id);
          rewriteAttributeMap(tags.get(id) ?? hooks.tagOf?.(id) ?? '', change.attributes, hooks);
        }
      }
      if (Array.isArray(data.texts)) {
        for (const text of data.texts) {
          if (isObj(text) && typeof text.value === 'string' && mentionsCssUrl(text.value)) {
            hooks.at?.(typeof text.id === 'number' ? text.id : -1);
            text.value = rewriteCss(text.value, hooks.resolve);
          }
        }
      }
      break;
    }
    case 8:
      rewriteRuleList(data.adds, hooks);
      if (typeof data.replace === 'string') data.replace = rewriteCss(data.replace, hooks.resolve);
      if (typeof data.replaceSync === 'string') data.replaceSync = rewriteCss(data.replaceSync, hooks.resolve);
      break;
    case 13:
      if (isObj(data.set) && typeof data.set.value === 'string') {
        data.set.value = rewriteCss(data.set.value, hooks.resolve);
      }
      break;
    case 15:
      if (Array.isArray(data.styles)) for (const s of data.styles) if (isObj(s)) rewriteRuleList(s.rules, hooks);
      break;
    default:
      break;
  }
  return event;
}
