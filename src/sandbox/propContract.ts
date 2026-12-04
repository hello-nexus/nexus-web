// Runtime prop check for a Wingman widget: the element tree the host receives is compared with the
// SDK catalog (sdk/docs/catalog.json), the same contract `nexus-app validate` reads. A prop the host
// cannot use (an unknown name, a wrong shape inside `Tabs.tabs`, a bad enum) otherwise draws an empty
// tab strip or a chart stuck on "Waiting for data" and raises nothing the model could read back.
// The value checks are sdk/cli/contractText.mjs, the code `nexus-app validate` runs; the element-level checks
// (unknown props, raw DOM) mirror validate.mjs and propContractParity.test.ts holds them together.

import { closest, q, clip, PROP_ALIASES, NO_STYLE, NO_STYLE_FIX, DOM_TO_SDK, checkSpec, type SpecHost, type SpecLit } from '../../sdk/cli/contractText.mjs';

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

/** `key` names the problem without the offending value, so a value that changes between scans is one issue. */
export interface PropIssue { code: string; message: string; fix?: string; key: string }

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

/** Null and undefined read as "not set yet" (a value still loading), so they are never a type error. */
function litOf(v: unknown): SpecLit | undefined {
  if (v === null || v === undefined) return undefined;
  if (typeof v === 'string') return { t: 'string', v };
  if (typeof v === 'number') return Number.isNaN(v) ? undefined : { t: 'number', v };
  if (typeof v === 'boolean') return { t: 'boolean', v };
  if (Array.isArray(v)) return { t: 'array', raw: v };
  // remote-dom hands the host a proxy for a function that crossed from the worker.
  if (typeof v === 'function') return { t: 'function' };
  if (typeof v === 'object') return { t: 'object', raw: v };
  return undefined;
}

function hostFor(out: PropIssue[]): SpecHost {
  return {
    emit: (code, message, fix, _node, key) => { out.push({ code, message, ...(fix ? { fix } : {}), key }); },
    elements: (lit) => (lit.raw as unknown[]).map(litOf),
    entries: (lit) => Object.entries(lit.raw as Record<string, unknown>).map(([key, value]) => ({ key, lit: litOf(value) })),
    // A live object is complete: nothing is hidden behind a spread or a computed key.
    opaque: () => false,
  };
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
      out.push({ code: 'raw-dom', message: `<${clip(el.element)}> is a raw DOM element; there is no DOM in an app`, fix: sdkName ? `use ${q(sdkName)}` : 'compose components from `UI`', key: `raw-dom|${el.element}` });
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
    out.push({ code: 'unknown-prop', message: `${spec.name} has no prop ${q(clip(name))}`, fix, key: `unknown-prop|${spec.name}|${clip(name)}` });
  }
  for (const [name, value] of Object.entries(el.properties)) {
    const ps = propSpecs.get(name);
    if (ps) checkSpec({ tones: ix.tones, icons: ix.icons, iconList: ix.catalog.icons }, ps, litOf(value), `${spec.name} ${name}`, hostFor(out));
  }
  return out;
}

export function formatIssue(i: PropIssue): string {
  return `${i.message} [${i.code}]${i.fix ? `. Fix: ${i.fix}` : ''}`;
}
