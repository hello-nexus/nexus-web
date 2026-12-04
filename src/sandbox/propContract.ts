// Runtime prop check for a Wingman widget: the element tree the host receives is compared with the
// SDK catalog (sdk/docs/catalog.json), the same contract `nexus-app validate` reads. A prop the host
// cannot use (an unknown name, a wrong shape inside `Tabs.tabs`, a bad enum) otherwise draws an empty
// tab strip or a chart stuck on "Waiting for data" and raises nothing the model could read back.
// Wording and codes mirror sdk/cli/validate.mjs; propContractParity.test.ts holds them together.

import { closest, q, oneOf, HEX, PROP_ALIASES, NO_STYLE, NO_STYLE_FIX, DOM_TO_SDK, NAMED_COLORS } from '../../sdk/cli/contractText.mjs';

export interface ValueSpec {
  kind: string;
  values?: readonly string[];
  of?: readonly ValueSpec[];
  item?: ValueSpec;
  fields?: readonly (ValueSpec & { name: string; required?: boolean })[];
  iconName?: boolean;
}
export interface PropSpec extends ValueSpec { name: string }
export interface ComponentSpec {
  name: string;
  element: string;
  props: readonly PropSpec[];
  events: readonly { prop: string; hostEvent: string }[];
  takesChildren: boolean;
}
export interface Catalog {
  components: readonly ComponentSpec[];
  tones: readonly string[];
  icons: readonly string[];
}

export interface PropIssue { code: string; message: string; fix?: string }

export interface ContractIndex {
  catalog: Catalog;
  byElement: Map<string, ComponentSpec>;
  tones: Set<string>;
  icons: Set<string>;
}

export function indexCatalog(catalog: Catalog): ContractIndex {
  return {
    catalog,
    byElement: new Map(catalog.components.map((c) => [c.element, c])),
    tones: new Set(catalog.tones),
    icons: new Set(catalog.icons),
  };
}

type Lit = { t: 'string'; v: string } | { t: 'number'; v: number } | { t: 'boolean'; v: boolean } | { t: 'array' } | { t: 'object' } | { t: 'function' };

/** Null and undefined read as "not set yet" (a value still loading), so they are never a type error. */
function litOf(v: unknown): Lit | undefined {
  if (v === null || v === undefined) return undefined;
  if (typeof v === 'string') return { t: 'string', v };
  if (typeof v === 'number') return Number.isNaN(v) ? undefined : { t: 'number', v };
  if (typeof v === 'boolean') return { t: 'boolean', v };
  if (Array.isArray(v)) return { t: 'array' };
  if (typeof v === 'function') return { t: 'function' };
  if (typeof v === 'object') return { t: 'object' };
  return undefined;
}

function accepts(spec: ValueSpec, lit: Lit, tones: Set<string>): boolean {
  switch (spec.kind) {
    case 'enum': return lit.t === 'string' && !!spec.values?.includes(lit.v);
    case 'tone': return lit.t === 'string' && tones.has(lit.v);
    case 'color': return lit.t === 'string' && (tones.has(lit.v) || HEX.test(lit.v));
    case 'string': case 'number': case 'boolean': return lit.t === spec.kind;
    case 'array': case 'tuple': return lit.t === 'array';
    case 'object': return lit.t === 'object';
    case 'function': return lit.t === 'function';
    case 'union': return !!spec.of?.some((o) => accepts(o, lit, tones));
    default: return true;
  }
}

function expected(spec: ValueSpec, tones: Set<string>): string {
  switch (spec.kind) {
    case 'enum': return `one of ${(spec.values ?? []).map((v) => `"${v}"`).join(', ')}`;
    case 'tone': return `a tone token (${oneOf([...tones], 6)})`;
    case 'color': return 'a tone token or a #rgb / #rrggbb color';
    case 'array': case 'tuple': return 'an array';
    case 'object': return 'an object';
    case 'union': return (spec.of ?? []).map((o) => expected(o, tones)).join(' or ');
    default: return `a ${spec.kind}`;
  }
}

const show = (lit: Lit): string => (lit.t === 'string' ? `"${lit.v}"` : lit.t === 'number' || lit.t === 'boolean' ? String(lit.v) : `a ${lit.t}`);

function checkValue(ix: ContractIndex, spec: ValueSpec, value: unknown, label: string, out: PropIssue[]): void {
  const lit = litOf(value);
  if (!lit) return;
  if (spec.kind === 'function' || spec.kind === 'node' || spec.kind === 'any') return;
  if (lit.t === 'function') return; // a function inside a prop never crosses to the host; the worker reports that itself
  if (spec.iconName && lit.t === 'string') {
    if (!ix.icons.has(lit.v)) {
      const c = closest(lit.v, ix.catalog.icons);
      out.push({ code: 'unknown-icon', message: `${label} "${lit.v}" is not an icon name`, fix: c ? `did you mean ${q(c)}?` : 'pick a name from the `icons` list in catalog.json' });
    }
    return;
  }
  if (!accepts(spec, lit, ix.tones)) {
    if (spec.kind === 'enum' && lit.t === 'string') {
      const values = spec.values ?? [];
      const c = closest(lit.v, values);
      out.push({ code: 'bad-enum', message: `${label} "${lit.v}" is not valid. Allowed: ${values.join(', ')}`, fix: c ? `did you mean ${q(c)}?` : `use one of ${values.map(q).join(', ')}` });
    } else if ((spec.kind === 'color' || spec.kind === 'tone' || (spec.kind === 'union' && spec.of?.some((o) => o.kind === 'color'))) && lit.t === 'string') {
      const norm = lit.v.toLowerCase().replace(/[_\s]+/g, '-');
      const c = [...ix.tones].find((t) => t.toLowerCase() === norm);
      const hex = NAMED_COLORS[norm];
      out.push({
        code: 'bad-color',
        message: `${label} "${lit.v}" is not a tone token or hex color`,
        fix: c ? `did you mean ${q(c)}?` : hex ? `named colors do nothing; use ${q(hex)}, or a token (${oneOf([...ix.tones], 8)})` : `use a token (${oneOf([...ix.tones], 8)}) or a #rrggbb hex color; named colors and rgb() do nothing`,
      });
    } else {
      let fix: string | undefined;
      if (spec.kind === 'number' && lit.t === 'string' && /^-?\d+(\.\d+)?$/.test(lit.v)) fix = `write it as a number: {${lit.v}}`;
      else if (spec.kind === 'boolean' && lit.t === 'string' && /^(true|false)$/.test(lit.v)) fix = `write it as a boolean: {${lit.v}}`;
      else if (spec.kind === 'string' && lit.t === 'number') fix = `write it as a string: "${lit.v}"`;
      else if (spec.kind === 'boolean' && lit.t === 'number') fix = 'use `true` or `false`';
      out.push({ code: 'bad-type', message: `${label} expects ${expected(spec, ix.tones)}, got ${show(lit)}`, fix: fix ?? `pass ${expected(spec, ix.tones)}` });
    }
    return;
  }
  if (lit.t === 'array' && spec.kind === 'array' && spec.item) {
    for (const el of value as unknown[]) checkValue(ix, spec.item, el, `${label} entry`, out);
  } else if (lit.t === 'object' && spec.kind === 'object' && spec.fields) checkObject(ix, spec, value as Record<string, unknown>, label, out);
  else if (lit.t === 'object' && spec.kind === 'union') {
    const o = spec.of?.find((x) => x.kind === 'object' && x.fields);
    if (o) checkObject(ix, o, value as Record<string, unknown>, label, out);
  }
}

function checkObject(ix: ContractIndex, spec: ValueSpec, obj: Record<string, unknown>, label: string, out: PropIssue[]): void {
  const fields = spec.fields ?? [];
  const names = fields.map((f) => f.name);
  for (const key of Object.keys(obj)) {
    const field = fields.find((f) => f.name === key);
    if (!field) {
      const c = closest(key, names);
      out.push({ code: 'unknown-field', message: `${label} has no field ${q(key)}`, fix: c ? `did you mean ${q(c)}? Fields: ${names.join(', ')}` : `fields: ${names.join(', ')}` });
    } else checkValue(ix, field, obj[key], `${label}.${key}`, out);
  }
  // A required field that is absent entirely; a present key holding undefined is a value still loading.
  for (const f of fields) {
    if (f.required && !(f.name in obj)) out.push({ code: 'missing-field', message: `${label} is missing the required field ${q(f.name)}`, fix: `add ${q(f.name)}` });
  }
}

export interface RuntimeElement {
  element: string;
  properties: Record<string, unknown>;
  attributes: Record<string, string>;
}

/** The issues one element raises: an unknown prop or raw DOM tag, and any value that does not match its spec. */
export function checkElement(ix: ContractIndex, el: RuntimeElement): PropIssue[] {
  const out: PropIssue[] = [];
  const spec = ix.byElement.get(el.element);
  if (!spec) {
    if (/^[a-z]+$/.test(el.element)) {
      const sdkName = DOM_TO_SDK[el.element];
      out.push({ code: 'raw-dom', message: `<${el.element}> is a raw DOM element; there is no DOM in an app`, fix: sdkName ? `use ${q(sdkName)}` : 'compose components from `UI`' });
    }
    return out;
  }
  const propSpecs = new Map(spec.props.map((p) => [p.name, p]));
  const eventNames = new Set(spec.events.map((e) => e.prop));
  const valid = [...propSpecs.keys(), ...eventNames, ...(spec.takesChildren ? ['children'] : [])];
  // An unknown prop never reaches the host (remote-dom syncs only declared properties); the worker lists them by
  // element name, and each arrives here as an attribute key.
  for (const name of Object.keys(el.attributes)) {
    if (name === 'slot' || propSpecs.has(name) || eventNames.has(name)) continue;
    const alias = PROP_ALIASES[name];
    let fix: string;
    if (NO_STYLE.includes(name)) fix = NO_STYLE_FIX;
    else if (alias && valid.includes(alias)) fix = `use ${q(alias)}`;
    else if (/^on[A-Z]/.test(name)) fix = eventNames.size ? `${spec.name} events: ${[...eventNames].join(', ')}` : `${spec.name} has no events; put the handler on a pressable component`;
    else {
      const c = closest(name, valid);
      fix = c ? `did you mean ${q(c)}?` : `valid props: ${valid.join(', ')}`;
    }
    out.push({ code: 'unknown-prop', message: `${spec.name} has no prop ${q(name)}`, fix });
  }
  for (const [name, value] of Object.entries(el.properties)) {
    const ps = propSpecs.get(name);
    if (ps) checkValue(ix, ps, value, `${spec.name} ${name}`, out);
  }
  return out;
}

export function formatIssue(i: PropIssue): string {
  return `${i.message} [${i.code}]${i.fix ? `. Fix: ${i.fix}` : ''}`;
}
