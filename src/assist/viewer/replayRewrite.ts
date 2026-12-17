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

const CSS_URL_RE = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"\s][^)]*?))\s*\)/gi;
const CSS_IMPORT_RE = /@import\s+(?:url\([^)]*\)|"[^"]*"|'[^']*')[^;]*;?/gi;

export function rewriteCss(css: string, resolve: UrlResolver): string {
  return css.replace(CSS_IMPORT_RE, '').replace(CSS_URL_RE, (_m, dq, sq, bare) => {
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
  if (t === 'meta' && lower === 'http-equiv') return null;
  if (t === 'script' && (lower === 'src' || lower === 'integrity')) return null;
  // rrweb carries an inlined stylesheet as the link's _cssText and rebuilds it as a style element.
  if (lower === 'style' || lower === '_csstext') return rewriteCss(value, resolve);
  if (lower === 'srcset' || lower === 'imagesrcset') return rewriteSrcset(value, resolve);
  if (URL_ATTRS.has(lower)) {
    if (lower === 'href' && (t === 'link' || t === 'base')) return BLANK_URL;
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

function rewriteNode(node: unknown, hooks: RewriteHooks): void {
  if (!isObj(node)) return;
  if (node.type === 2 && typeof node.tagName === 'string' && isObj(node.attributes)) {
    rewriteAttributeMap(node.tagName, node.attributes, hooks);
  } else if (node.type === 3 && node.isStyle === true && typeof node.textContent === 'string') {
    node.textContent = rewriteCss(node.textContent, hooks.resolve);
  }
  if (Array.isArray(node.childNodes)) for (const child of node.childNodes) rewriteNode(child, hooks);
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
  if (e.type === 2) {
    rewriteNode(data.node, hooks);
    return event;
  }
  if (e.type !== 3) return event;
  switch (data.source) {
    case 0: {
      if (Array.isArray(data.adds)) for (const add of data.adds) if (isObj(add)) rewriteNode(add.node, hooks);
      if (Array.isArray(data.attributes)) {
        for (const change of data.attributes) {
          // The record does not name the element's tag, so tag-specific rules cannot apply here.
          if (isObj(change) && isObj(change.attributes)) rewriteAttributeMap('', change.attributes, hooks);
        }
      }
      if (Array.isArray(data.texts)) {
        for (const text of data.texts) {
          if (isObj(text) && typeof text.value === 'string' && /url\(|@import/i.test(text.value)) {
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
