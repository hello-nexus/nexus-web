// Client-side capability matcher backed by src/api/supportCapabilities.json.
//
// In normal builds (__ASSIST_DASHBOARD__ === false), callers in
// assistTransport.ts short-circuit before calling into this module and nothing
// runs at module top level, so Rollup tree-shakes both this module and
// supportCapabilities.json completely out of normal/phone/service bundles.

import rawCapabilities from './supportCapabilities.json';

export type AssistRouteClass = 'View' | 'Change' | 'Never';

export interface SupportCapabilityRoute {
  readonly method: string;
  readonly template: string;
  readonly class: AssistRouteClass;
}

export interface SupportCapabilitiesDocument {
  readonly version: number;
  readonly routes: readonly SupportCapabilityRoute[];
  readonly topics: readonly string[];
}

type SegmentMatcher =
  | { kind: 'literal'; value: string }
  | { kind: 'param'; constraint: string | null; optional: boolean }
  | { kind: 'catchall'; constraint: string | null };

interface CompiledRoute {
  readonly method: string;
  readonly template: string;
  readonly cls: AssistRouteClass;
  readonly segments: readonly SegmentMatcher[];
  readonly hasCatchAll: boolean;
  readonly literalCount: number;
  readonly constrainedParamCount: number;
}

interface CompiledCapabilities {
  readonly byMethod: ReadonlyMap<string, readonly CompiledRoute[]>;
  readonly topics: ReadonlySet<string>;
}

const INT32_MIN = -2147483648;
const INT32_MAX = 2147483647;
const INT_RE = /^-?\d+$/;
const FLOAT_RE = /^-?\d+(?:\.\d+)?$/;
const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALPHA_RE = /^[a-z]+$/i;

function stripQueryAndHash(rawPath: string): string {
  const q = rawPath.indexOf('?');
  const h = rawPath.indexOf('#');
  let end = rawPath.length;
  if (q !== -1 && q < end) end = q;
  if (h !== -1 && h < end) end = h;
  return rawPath.slice(0, end);
}

/**
 * Normalizes a request path or route template to lowercase segments with
 * leading/trailing slashes stripped (ASP.NET Core routing is case-insensitive
 * and treats trailing slashes on non-root paths as equivalent).
 */
export function normalizeRoutePath(rawPath: string): string {
  let clean = stripQueryAndHash(rawPath).trim();
  if (!clean) return '/';
  if (!clean.startsWith('/')) clean = `/${clean}`;
  while (clean.length > 1 && clean.endsWith('/')) {
    clean = clean.slice(0, -1);
  }
  return clean.toLowerCase();
}

function splitSegments(normalizedPath: string): string[] {
  if (normalizedPath === '/') return [];
  return normalizedPath.slice(1).split('/');
}

function parseTemplateSegment(rawSegment: string): SegmentMatcher {
  if (rawSegment.startsWith('{') && rawSegment.endsWith('}')) {
    const inner = rawSegment.slice(1, -1);
    if (inner.startsWith('*')) {
      const colonIdx = inner.indexOf(':');
      const constraint = colonIdx === -1 ? null : inner.slice(colonIdx + 1).toLowerCase();
      return { kind: 'catchall', constraint };
    }
    const optional = inner.endsWith('?');
    const withoutOpt = optional ? inner.slice(0, -1) : inner;
    const colonIdx = withoutOpt.indexOf(':');
    const constraint = colonIdx === -1 ? null : withoutOpt.slice(colonIdx + 1).toLowerCase();
    return { kind: 'param', constraint, optional };
  }
  return { kind: 'literal', value: rawSegment.toLowerCase() };
}

function matchesConstraint(segment: string, constraint: string | null): boolean {
  if (!segment) return false;
  if (!constraint) return true;
  // Support chained constraints like int:min(1)
  for (const part of constraint.split(':')) {
    if (!matchesSingleConstraint(segment, part)) return false;
  }
  return true;
}

function matchesSingleConstraint(segment: string, constraint: string): boolean {
  if (constraint === 'int') {
    if (!INT_RE.test(segment)) return false;
    const n = Number(segment);
    return Number.isSafeInteger(n) && n >= INT32_MIN && n <= INT32_MAX;
  }
  if (constraint === 'long') {
    return INT_RE.test(segment);
  }
  if (constraint === 'bool') {
    return segment === 'true' || segment === 'false';
  }
  if (constraint === 'guid') {
    return GUID_RE.test(segment);
  }
  if (constraint === 'alpha') {
    return ALPHA_RE.test(segment);
  }
  if (constraint === 'float' || constraint === 'double' || constraint === 'decimal') {
    return FLOAT_RE.test(segment);
  }
  if (constraint.startsWith('minlength(') && constraint.endsWith(')')) {
    const n = Number(constraint.slice(10, -1));
    return Number.isFinite(n) && segment.length >= n;
  }
  if (constraint.startsWith('maxlength(') && constraint.endsWith(')')) {
    const n = Number(constraint.slice(10, -1));
    return Number.isFinite(n) && segment.length <= n;
  }
  if (constraint.startsWith('length(') && constraint.endsWith(')')) {
    const args = constraint.slice(7, -1).split(',').map(Number);
    if (args.length === 1 && Number.isFinite(args[0])) return segment.length === args[0];
    if (args.length === 2 && Number.isFinite(args[0]) && Number.isFinite(args[1])) {
      return segment.length >= args[0] && segment.length <= args[1];
    }
    return false;
  }
  // Fail closed on any unknown route constraint.
  return false;
}

function matchRoute(route: CompiledRoute, pathSegments: readonly string[]): boolean {
  const tplSegs = route.segments;
  let pi = 0;
  for (let ti = 0; ti < tplSegs.length; ti++) {
    const seg = tplSegs[ti]!;
    if (seg.kind === 'catchall') {
      // {*rest} / {**rest} matches zero or more remaining segments.
      if (seg.constraint === 'nonfile') {
        const last = pathSegments[pathSegments.length - 1];
        if (last && last.includes('.')) return false;
      }
      return true;
    }
    if (pi >= pathSegments.length) {
      return seg.kind === 'param' && seg.optional;
    }
    const actual = pathSegments[pi]!;
    if (seg.kind === 'literal') {
      if (actual !== seg.value) return false;
    } else if (!matchesConstraint(actual, seg.constraint)) {
      return false;
    }
    pi++;
  }
  return pi === pathSegments.length;
}

function compareRouteSpecificity(a: CompiledRoute, b: CompiledRoute): number {
  // Prefer non-catch-all over catch-all, then more literal segments, then more constrained params.
  if (a.hasCatchAll !== b.hasCatchAll) return a.hasCatchAll ? 1 : -1;
  if (a.literalCount !== b.literalCount) return b.literalCount - a.literalCount;
  if (a.constrainedParamCount !== b.constrainedParamCount) {
    return b.constrainedParamCount - a.constrainedParamCount;
  }
  return b.segments.length - a.segments.length;
}

let cached: CompiledCapabilities | null = null;

function getCompiledCapabilities(): CompiledCapabilities {
  if (cached) return cached;
  const doc = rawCapabilities as SupportCapabilitiesDocument;
  const byMethod = new Map<string, CompiledRoute[]>();

  for (const r of doc.routes) {
    const method = r.method.toUpperCase();
    const normalized = normalizeRoutePath(r.template);
    const rawSegs = splitSegments(normalized);
    const segments = rawSegs.map(parseTemplateSegment);
    let literalCount = 0;
    let constrainedParamCount = 0;
    let hasCatchAll = false;
    for (const seg of segments) {
      if (seg.kind === 'literal') literalCount++;
      else if (seg.kind === 'catchall') hasCatchAll = true;
      else if (seg.constraint !== null) constrainedParamCount++;
    }
    const compiled: CompiledRoute = {
      method,
      template: r.template,
      cls: r.class,
      segments,
      hasCatchAll,
      literalCount,
      constrainedParamCount,
    };
    const list = byMethod.get(method);
    if (list) list.push(compiled);
    else byMethod.set(method, [compiled]);
  }

  for (const list of byMethod.values()) {
    list.sort(compareRouteSpecificity);
  }

  const topics = new Set<string>();
  for (const t of doc.topics) {
    const trimmed = t.trim().toLowerCase();
    if (trimmed) topics.add(trimmed);
  }

  cached = { byMethod, topics };
  return cached;
}

const UNSAFE_RAW_PATH_RE = /\\|\0|\/\/|%2f|%5c|%00|%2e/i;

function parseSafeRequestSegments(rawPath: string): string[] | null {
  const clean = stripQueryAndHash(rawPath).trim();
  if (!clean) return [];
  if (UNSAFE_RAW_PATH_RE.test(clean)) return null;
  const normalized = normalizeRoutePath(clean);
  const segments = splitSegments(normalized);
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..') return null;
    let decoded: string;
    try {
      decoded = decodeURIComponent(seg);
    } catch {
      return null;
    }
    if (!decoded || decoded === '.' || decoded === '..' || decoded.includes('/') || decoded.includes('\\') || decoded.includes('\0')) {
      return null;
    }
  }
  return segments;
}

// The service opens every GET read except its own deny list and redacts
// secrets, so the rep side treats any read as View and lets the service decide.
export function matchAssistRouteCapability(
  method: string,
  rawPath: string,
): AssistRouteClass | null {
  const cls = matchDeclaredRouteCapability(method, rawPath);
  const m = method.toUpperCase();
  if ((m === 'GET' || m === 'HEAD') && cls !== 'Change' && parseSafeRequestSegments(rawPath) !== null) return 'View';
  return cls;
}

function matchDeclaredRouteCapability(
  method: string,
  rawPath: string,
): AssistRouteClass | null {
  const pathSegments = parseSafeRequestSegments(rawPath);
  if (pathSegments === null) return null;

  const { byMethod } = getCompiledCapabilities();
  const normalizedMethod = method.toUpperCase();

  // For HEAD, ASP.NET Core MapGet also handles HEAD; evaluate non-catch-all
  // HEAD and GET routes by specificity before falling back to catch-alls so
  // HEAD /{*path:nonfile} [Never] does not shadow concrete GET View routes.
  if (normalizedMethod === 'HEAD') {
    const headList = byMethod.get('HEAD') ?? [];
    const getList = byMethod.get('GET') ?? [];
    const concrete = [...headList, ...getList]
      .filter((r) => !r.hasCatchAll)
      .sort(compareRouteSpecificity);
    for (const route of concrete) {
      if (matchRoute(route, pathSegments)) return route.cls;
    }
    const catchAlls = [...headList, ...getList]
      .filter((r) => r.hasCatchAll)
      .sort(compareRouteSpecificity);
    for (const route of catchAlls) {
      if (matchRoute(route, pathSegments)) return route.cls;
    }
  } else {
    const candidates = byMethod.get(normalizedMethod);
    if (candidates) {
      for (const route of candidates) {
        if (matchRoute(route, pathSegments)) return route.cls;
      }
    }
  }
  const anyCandidates = byMethod.get('ANY');
  if (anyCandidates) {
    for (const route of anyCandidates) {
      if (matchRoute(route, pathSegments)) return route.cls;
    }
  }
  return null;
}

export function isAssistRequestAllowedByCapabilities(
  method: string,
  rawPath: string,
  hasWriteGrant: boolean,
): boolean {
  const cls = matchAssistRouteCapability(method, rawPath);
  if (cls === 'View') return true;
  if (cls === 'Change') return hasWriteGrant;
  return false;
}

export function isAssistTopicAllowedByCapabilities(topic: string): boolean {
  const trimmed = topic.trim().toLowerCase();
  return trimmed.length > 0;
}
