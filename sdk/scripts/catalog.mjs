// Shapes sdk/docs/catalog.json from the raw material gen-reference.mjs extracts; it lists no component by name.

import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as SCHEMA from '../cli/schema.mjs';

const read = (p) => readFileSync(p, 'utf8');
const sourceFile = (path) => ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);

// ---- limits the host enforces on author values -----------------------------------------
// The constants live in src/sandbox/ui/hostHelpers.ts; this table only says which prop each
// one bounds. A constant that disappears fails generation.
const LIMIT_BINDINGS = [
  { component: 'Text', prop: 'maxLines', constant: 'MAX_LINES', as: 'range', min: 1 },
  { component: 'Sparkline', prop: 'height', constant: 'SPARKLINE_HEIGHT', as: 'range' },
  { component: 'Sparkline', prop: 'strokeWidth', constant: 'SPARKLINE_STROKE', as: 'range' },
  { component: 'Sparkline', prop: 'sampleCount', constant: 'SPARKLINE_SAMPLES', as: 'range' },
  { component: 'Avatar', prop: 'size', constant: 'AVATAR_SIZE', as: 'range' },
  { component: 'Slider', prop: 'unit', constant: 'MAX_UNIT_LENGTH', as: 'maxLength' },
  { component: 'InfoRows', prop: 'rows', constant: 'MAX_ROWS', as: 'maxItems' },
  { component: 'Swatches', prop: 'colors', constant: 'MAX_SWATCHES', as: 'maxItems' },
  { component: 'Notice', prop: 'actions', constant: 'MAX_ACTIONS', as: 'maxItems' },
  { component: 'ConfirmDialog', prop: 'bullets', constant: 'MAX_BULLETS', as: 'maxItems' },
  { component: 'Chart', prop: 'series', constant: 'MAX_CHART_SERIES', as: 'maxItems' },
  { component: 'Chart', prop: 'thresholds', constant: 'MAX_CHART_THRESHOLDS', as: 'maxItems' },
  { component: 'Chart', prop: 'bands', constant: 'MAX_CHART_BANDS', as: 'maxItems' },
  { component: 'Chart', prop: 'decimals', constant: 'MAX_DECIMALS', as: 'range', min: 0 },
  { component: 'Chart', prop: 'height', constant: 'CHART_HEIGHT', as: 'range' },
  { component: 'Brush', prop: 'height', constant: 'BRUSH_HEIGHT', as: 'range' },
  { component: 'Brush', prop: 'silhouette', constant: 'MAX_SILHOUETTE', as: 'maxItems' },
  { component: 'Markdown', prop: 'value', constant: 'MAX_MARKDOWN_LENGTH', as: 'maxLength' },
  { component: 'PromptDialog', prop: 'maxLength', constant: 'MAX_PROMPT_LENGTH', as: 'range', min: 1 },
  { component: 'ChartSeriesInput', prop: 'candles', constant: 'MAX_CANDLES', as: 'maxItems' },
];

// Author props the component turns into child elements, so the host never receives them as properties.
const CHILD_PROPS = { Popover: ['trigger'] };

// MAX_TEXT and MAX_CHART_POINTS cap each entry of a list, not a prop of their own.
const UNBOUND_LIMITS = ['MAX_TEXT', 'MAX_CHART_POINTS'];

function numeric(node) {
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (ts.isPrefixUnaryExpression(node) && ts.isNumericLiteral(node.operand)) return -Number(node.operand.text);
  return undefined;
}

/** Numeric constants of hostHelpers.ts: a number, or an object of numbers. */
export function readHostConstants(path) {
  const out = {};
  for (const st of sourceFile(path).statements) {
    if (!ts.isVariableStatement(st)) continue;
    for (const d of st.declarationList.declarations) {
      if (!d.initializer || !ts.isIdentifier(d.name)) continue;
      const init = ts.isAsExpression(d.initializer) ? d.initializer.expression : d.initializer;
      const n = numeric(init);
      if (n !== undefined) out[d.name.text] = n;
      else if (ts.isObjectLiteralExpression(init)) {
        const o = {};
        for (const p of init.properties) if (ts.isPropertyAssignment(p) && numeric(p.initializer) !== undefined) o[p.name.getText()] = numeric(p.initializer);
        if (Object.keys(o).length) out[d.name.text] = o;
      }
    }
  }
  return out;
}

/** Topic names of src/sandbox/appTopics.ts (the keys of APP_TOPICS). */
export function readTopics(path) {
  for (const st of sourceFile(path).statements) {
    if (!ts.isVariableStatement(st)) continue;
    for (const d of st.declarationList.declarations) {
      if (d.name.getText() !== 'APP_TOPICS' || !d.initializer || !ts.isObjectLiteralExpression(d.initializer)) continue;
      return d.initializer.properties.map((p) => p.name.text ?? p.name.getText().replace(/^['"]|['"]$/g, ''));
    }
  }
  throw new Error('could not read APP_TOPICS from src/sandbox/appTopics.ts');
}

/** Sensor id families flattenFrame emits: `push('<family>', source)` calls and `parentId = `<family>.${...}`` templates. */
export function readSensorFamilies(path) {
  const found = new Set();
  const visit = (n) => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'push' && n.arguments.length === 2 && ts.isStringLiteral(n.arguments[0]) && /^[a-z]+$/.test(n.arguments[0].text)) found.add(n.arguments[0].text);
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === 'parentId' && n.initializer && ts.isTemplateExpression(n.initializer)) {
      const m = /^([a-z]+)\.$/.exec(n.initializer.head.text);
      if (m) found.add(m[1]);
    }
    ts.forEachChild(n, visit);
  };
  visit(sourceFile(path));
  if (found.size === 0) throw new Error('could not read the sensor families from src/sandbox/sensorFlatten.ts');
  return [...found].sort();
}

/** The contract: element tag -> { properties, events }. */
export function readContract(path) {
  const sf = sourceFile(path);
  const out = {};
  const strings = (n) => (n && ts.isArrayLiteralExpression(n) ? n.elements.filter(ts.isStringLiteral).map((e) => e.text) : []);
  sf.forEachChild((n) => {
    if (!ts.isVariableStatement(n)) return;
    for (const d of n.declarationList.declarations) {
      if (d.name.getText(sf) !== 'UI_ELEMENTS' || !d.initializer) continue;
      let obj = d.initializer;
      while (ts.isAsExpression(obj) || ts.isSatisfiesExpression(obj)) obj = obj.expression;
      for (const p of obj.properties) {
        const tag = p.name.text;
        const props = p.initializer.properties.find((x) => x.name.getText(sf) === 'properties');
        const events = p.initializer.properties.find((x) => x.name.getText(sf) === 'events');
        out[tag] = { properties: strings(props?.initializer), events: strings(events?.initializer) };
      }
    }
  });
  return out;
}

// ---- type classification ----------------------------------------------------------------

/**
 * Describes a prop's type for the validator: { kind, values?, item?, fields?, of? }.
 * kinds: enum, string, number, boolean, color, tone, array, tuple, object, node, function, union, any.
 */
function makeClassifier({ aliases, interfaces, tones }) {
  const aliasText = new Map(aliases.map((a) => [a.name, a.type]));
  const fieldsOf = (name, seen) => {
    const i = interfaces.get(name);
    if (!i) return undefined;
    return i.members.map((m) => member(m, seen));
  };
  const nodeOf = (text) => {
    const sf = ts.createSourceFile('t.ts', `type T = ${text};`, ts.ScriptTarget.Latest, true);
    return sf.statements[0].type;
  };
  function describe(n, seen) {
    if (ts.isParenthesizedTypeNode(n)) return describe(n.type, seen);
    if (ts.isUnionTypeNode(n)) {
      const parts = n.types.map((t) => describe(t, seen)).filter((p) => !(p.kind === 'any' && p.nullish));
      const enums = parts.filter((p) => p.kind === 'enum');
      const rest = parts.filter((p) => p.kind !== 'enum');
      const merged = enums.length ? [{ kind: 'enum', values: enums.flatMap((e) => e.values) }, ...rest] : rest;
      const flat = [];
      for (const p of merged) if (!flat.some((q) => q.kind === p.kind && q.kind !== 'array' && q.kind !== 'object' && q.kind !== 'tuple')) flat.push(p);
      return flat.length === 1 ? flat[0] : { kind: 'union', of: flat };
    }
    if (ts.isLiteralTypeNode(n)) {
      if (ts.isStringLiteral(n.literal)) return { kind: 'enum', values: [n.literal.text] };
      if (n.literal.kind === ts.SyntaxKind.TrueKeyword || n.literal.kind === ts.SyntaxKind.FalseKeyword) return { kind: 'boolean' };
      if (ts.isNumericLiteral(n.literal)) return { kind: 'number' };
      if (n.literal.kind === ts.SyntaxKind.NullKeyword) return { kind: 'any', nullish: true };
    }
    switch (n.kind) {
      case ts.SyntaxKind.StringKeyword: return { kind: 'string' };
      case ts.SyntaxKind.NumberKeyword: return { kind: 'number' };
      case ts.SyntaxKind.BooleanKeyword: return { kind: 'boolean' };
      case ts.SyntaxKind.UndefinedKeyword: return { kind: 'any', nullish: true };
      case ts.SyntaxKind.UnknownKeyword: case ts.SyntaxKind.AnyKeyword: return { kind: 'any' };
      default: break;
    }
    if (ts.isTemplateLiteralTypeNode(n)) return { kind: 'string' };
    if (ts.isArrayTypeNode(n)) return { kind: 'array', item: describe(n.elementType, seen) };
    if (ts.isTupleTypeNode(n)) return { kind: 'tuple', items: n.elements.map((e) => describe(e, seen)) };
    if (ts.isFunctionTypeNode(n)) return { kind: 'function' };
    if (ts.isTypeLiteralNode(n)) {
      return { kind: 'object', fields: n.members.filter(ts.isPropertySignature).map((m) => ({ name: m.name.getText(), ...describe(m.type, seen), required: !m.questionToken, type: m.type.getText().replace(/\s+/g, ' ') })) };
    }
    if (ts.isTypeReferenceNode(n)) {
      const name = n.typeName.getText();
      if (name === 'UiColor') return { kind: 'color' };
      if (name === 'UiTone') return { kind: 'tone' };
      if (name === 'ReactNode') return { kind: 'node' };
      if (name === 'Record') return { kind: 'object' };
      if (name === 'Array' && n.typeArguments?.length === 1) return { kind: 'array', item: describe(n.typeArguments[0], seen) };
      if (aliasText.has(name)) return describe(nodeOf(aliasText.get(name)), seen);
      if (interfaces.has(name) && !seen.includes(name) && seen.length < 3) return { kind: 'object', interface: name, fields: fieldsOf(name, [...seen, name]) };
      if (interfaces.has(name)) return { kind: 'object', interface: name };
    }
    return { kind: 'any' };
  }
  function member(m, seen = []) {
    const d = describe(nodeOf(m.type), seen);
    return { name: m.name, type: m.type, ...d, required: !m.optional, ...(m.name === 'icon' || m.name === 'thumbIcon' ? { iconName: true } : {}), ...(m.doc ? { doc: m.doc } : {}) };
  }
  return { describe: (text) => describe(nodeOf(text), []), member, tones };
}

// A handler's payload type and whether it is one at all.
function handlerPayload(typeText) {
  const sf = ts.createSourceFile('t.ts', `type T = ${typeText};`, ts.ScriptTarget.Latest, true);
  let n = sf.statements[0].type;
  while (ts.isParenthesizedTypeNode(n) || ts.isUnionTypeNode(n)) n = ts.isParenthesizedTypeNode(n) ? n.type : n.types.find(ts.isFunctionTypeNode) ?? n.types[0];
  if (!ts.isFunctionTypeNode(n)) return undefined;
  return { payload: n.parameters.length ? n.parameters.map((p) => p.type?.getText() ?? 'unknown').join(', ') : null };
}

// A default the doc comment states outright. Wrong data is worse than none, so only a few
// unambiguous phrasings count.
function docDefault(doc) {
  let m = /\(default (true|false|-?\d+(?:\.\d+)?)\)/.exec(doc);
  if (m) return JSON.parse(m[1]);
  m = /\b(on|off) (?:unless (?:false|set)|by default)\b/i.exec(doc);
  if (m) return m[1].toLowerCase() === 'on';
  m = /^`?(\w+)`? \(default\)/.exec(doc) ?? /;? `(\w+)` \(default\)/.exec(doc);
  if (m) return m[1];
  m = /\bdefault (true|false)\b/.exec(doc) ?? /\(([a-z]+) unless `\w+`\)/.exec(doc);
  if (m) return m[1] === 'true' ? true : m[1] === 'false' ? false : m[1];
  return undefined;
}

// ---- examples ---------------------------------------------------------------------------

const SAMPLE_BY_NAME = {
  src: 'https://example.com/image.png', uploadPath: '/media/upload', videoId: 'VIDEO_ID', renderer: 'renderer.mjs',
  scale: 1, pageCount: 1,
  label: 'Label', title: 'Title', name: 'Name', message: 'Message', body: 'Body', hint: 'Hint', key: 'one', value: 0, text: 'Text',
};

function sample(spec, name) {
  const named = SAMPLE_BY_NAME[name];
  const accepts = (k) => spec.kind === k || (spec.kind === 'union' && spec.of.some((o) => o.kind === k));
  if (typeof named === 'string' && accepts('string')) return named;
  if (typeof named === 'number' && accepts('number')) return named;
  if (accepts('string') && /\bhex\b/i.test(spec.doc ?? '')) return '#ff8800';
  switch (spec.kind) {
    case 'enum': return spec.values[0];
    case 'string': return 'text';
    case 'number': return 0;
    case 'boolean': return true;
    case 'color': case 'tone': return 'accent';
    case 'array': return spec.item?.fields ? [sampleObject(spec.item)] : [];
    case 'object': return spec.fields ? sampleObject(spec) : {};
    case 'tuple': return spec.items.map((x) => sample(x, ''));
    case 'union': return sample(spec.of[0], name);
    default: return 0;
  }
}
function sampleObject(spec) {
  const o = {};
  for (const f of spec.fields ?? []) if (f.required) o[f.name] = sample(f, f.name);
  return o;
}
function lit(v) {
  if (Array.isArray(v)) return `[${v.map(lit).join(', ')}]`;
  if (v && typeof v === 'object') {
    const e = Object.entries(v);
    return e.length ? `{ ${e.map(([k, x]) => `${k}: ${lit(x)}`).join(', ')} }` : '{}';
  }
  return typeof v === 'string' ? `'${v}'` : String(v);
}
const jsxAttr = (name, v) => (typeof v === 'string' ? `${name}="${v}"` : `${name}={${lit(v)}}`);

function exampleFor(c) {
  if (c.name === 'Text') return '<Text value="Hello" />';
  const required = c.props.filter((p) => p.required);
  // A component with nothing required still needs something to show: its text prop, or its glyph name.
  const optional = required.length ? [] : c.props.filter((p) => (p.kind === 'string' && ['label', 'title'].includes(p.name)) || p.iconName && p.name === 'name').slice(0, 1);
  const attrs = [...required, ...optional].map((p) => jsxAttr(p.name, p.iconName ? 'cpu' : sample(p, p.name)));
  const open = `<${c.name}${attrs.length ? ' ' + attrs.join(' ') : ''}`;
  return c.takesChildren && !optional.length ? `${open}><Text value="Hello" /></${c.name}>` : `${open} />`;
}

// Argument names of an action, from its descriptor fields or its hand-written signature
// (`{ id: string, value: ... }`, plus any "alias `x`" it names). Undefined when not derivable.
function argKeysOf(a) {
  if (a.argFields) return a.argFields.map((f) => f.name);
  const m = /^`\{([^}]*)\}`/.exec(a.args ?? '');
  if (!m) return undefined;
  const keys = [...m[1].matchAll(/(?:^|[,\s{])(\w+)\??:/g)].map((x) => x[1]);
  const alias = [...(a.args ?? '').matchAll(/alias `(\w+)`/g)].map((x) => x[1]);
  return keys.length ? [...new Set([...keys, ...alias])] : undefined;
}

// ---- assembly ---------------------------------------------------------------------------

/**
 * @param {object} i the raw material, all extracted by gen-reference.mjs from the SDK source
 */
export function buildCatalog(i) {
  const interfaces = new Map(i.interfaces.map((x) => [x.name, x]));
  const { describe, member } = makeClassifier({ aliases: i.aliases, interfaces, tones: i.tones });
  const constants = readHostConstants(i.paths.hostHelpers);
  const contract = readContract(i.paths.contract);
  const clean = i.clean;
  const since = (key) => SCHEMA.SINCE[key];

  const byName = new Map(i.components.map((c) => [c.name, c]));
  const hookNames = new Set(i.hooks.map((h) => h.name));
  const baseline = new Set(JSON.parse(read(i.paths.baseline)).names);
  const exists = new Set([...byName.keys(), ...hookNames, ...i.components.flatMap((c) => c.members.filter((m) => m.name !== 'children').map((m) => `${c.name}.${m.name}`))]);
  for (const key of Object.keys(SCHEMA.SINCE)) {
    if (!exists.has(key)) throw new Error(`schema.mjs SINCE names "${key}", which the SDK no longer has`);
    if (baseline.has(key)) throw new Error(`schema.mjs SINCE names "${key}", which is in the v${SCHEMA.BASELINE_NEXUS_VERSION} baseline`);
  }
  const seriesMembers = new Set((i.interfaces.find((x) => x.name === 'ChartSeriesInput')?.members ?? []).map((m) => m.name));
  for (const v of SCHEMA.VALUE_SINCE) {
    if (!v.name.startsWith('Chart.series.') || !seriesMembers.has(v.key)) throw new Error(`schema.mjs VALUE_SINCE names "${v.name}", but ChartSeriesInput has no "${v.key}" in ui.tsx`);
  }
  // A prop of a new component is covered by the component's own entry.
  const unversioned = [...exists].filter((k) => !baseline.has(k) && !(k in SCHEMA.SINCE) && !(k.split('.')[0] in SCHEMA.SINCE));
  if (unversioned.length) throw new Error(`new since the v${SCHEMA.BASELINE_NEXUS_VERSION} baseline with no version floor. Add each to SINCE in sdk/cli/schema.mjs (the first Nexus version that has it, NEXT for the unreleased release):\n  ${unversioned.join('\n  ')}`);
  const capLike = Object.keys(constants).filter((k) => /^MAX_|_(HEIGHT|STROKE|SAMPLES|SIZE)$/.test(k) && !UNBOUND_LIMITS.includes(k));
  const unbound = capLike.filter((k) => !LIMIT_BINDINGS.some((b) => b.constant === k));
  if (unbound.length) throw new Error(`hostHelpers.ts caps ${unbound.join(', ')} are bound to no prop. Add them to LIMIT_BINDINGS in sdk/scripts/catalog.mjs (or to UNBOUND_LIMITS with the reason)`);
  for (const b of LIMIT_BINDINGS) {
    if (!(b.constant in constants)) throw new Error(`catalog limit ${b.component}.${b.prop} needs ${b.constant} in src/sandbox/ui/hostHelpers.ts, which no longer defines it`);
    if (byName.has(b.component) && !byName.get(b.component).members.some((m) => m.name === b.prop)) throw new Error(`catalog limit names ${b.component}.${b.prop}, which ui.tsx no longer has`);
  }

  const drift = [];
  const components = i.components.map((c) => {
    const pairs = [...c.init.matchAll(/\[\s*'(on\w+)'\s*,\s*'(\w+)'\s*\]/g)].map((m) => [m[1], m[2]]);
    const hostEventFor = (prop) => {
      const direct = pairs.find(([p]) => p === prop);
      if (direct) return direct[1];
      const parent = pairs.find(([p]) => prop.startsWith(p));
      return parent ? parent[1] : null;
    };
    const props = [];
    const events = [];
    for (const m of c.members) {
      if (m.name === 'children') continue;
      const handler = handlerPayload(m.type);
      if (handler) {
        events.push({ prop: m.name, hostEvent: hostEventFor(m.name), payload: handler.payload, ...(m.doc ? { doc: clean(m.doc) } : {}), ...(since(`${c.name}.${m.name}`) ? { since: since(`${c.name}.${m.name}`) } : {}) });
        continue;
      }
      const spec = member({ ...m, type: m.type });
      const entry = { name: spec.name, type: clean(spec.type), kind: spec.kind };
      for (const k of ['values', 'item', 'fields', 'of', 'items', 'interface']) if (spec[k] !== undefined) entry[k] = spec[k];
      entry.required = spec.required;
      if (spec.iconName) entry.iconName = true;
      const def = docDefault(m.doc);
      if (def !== undefined) entry.default = def;
      if (m.doc) entry.doc = clean(m.doc);
      const limit = LIMIT_BINDINGS.find((b) => b.component === c.name && b.prop === m.name);
      if (limit) {
        const v = constants[limit.constant];
        if (limit.as === 'range') {
          entry.limits = { min: limit.min ?? v.min, max: typeof v === 'number' ? v : v.max };
          if (entry.default === undefined && typeof v.fallback === 'number') entry.default = v.fallback;
        } else entry.limits = { [limit.as]: v };
      }
      if (c.name === 'Icon' && m.name === 'name') entry.iconName = true;
      if (since(`${c.name}.${m.name}`)) entry.since = since(`${c.name}.${m.name}`);
      props.push(entry);
    }
    // The host forwards only the properties and events the contract lists; a typed prop outside
    // it would be dropped silently.
    const spec = contract[c.tag];
    if (!spec) drift.push(`${c.name}: no ${c.tag} entry in the contract`);
    else {
      for (const p of props) if (!spec.properties.includes(p.name) && !CHILD_PROPS[c.name]?.includes(p.name)) drift.push(`${c.name}.${p.name} is typed in ui.tsx but is not a ${c.tag} contract property`);
      for (const e of events) if (e.hostEvent && !spec.events.includes(e.hostEvent)) drift.push(`${c.name}.${e.prop} maps to event "${e.hostEvent}", which ${c.tag} does not list in the contract`);
    }
    const entry = {
      name: c.name,
      element: c.tag,
      category: i.categoryOf(c.name),
      purpose: clean(i.blurbs[c.name]),
      takesChildren: c.members.some((m) => m.name === 'children'),
      props,
      events,
    };
    if (since(c.name)) entry.since = since(c.name);
    entry.example = exampleFor(entry);
    return entry;
  });
  if (drift.length) throw new Error(`the SDK author types and the contract disagree:\n  ${drift.join('\n  ')}`);

  const hooks = i.hooks.map((h) => ({
    name: h.name,
    signature: clean(h.sig),
    description: h.doc,
    ...(i.requires[h.name] ? { requires: i.requires[h.name] } : {}),
    ...(since(h.name) ? { since: since(h.name) } : {}),
  }));

  const topics = readTopics(i.paths.topics);
  const actionNames = new Set(i.actions.map((a) => a.name));
  for (const t of topics) if (!actionNames.has(t)) throw new Error(`topic "${t}" has no dispatch action of the same name in dispatch-actions.json`);
  const EXTRA = { 'system.openUrl': 'The link host must also be in capabilities["net.fetch"].' };
  const dispatchActions = i.actions.map((a) => ({
    name: a.name,
    kind: a.kind,
    origin: a.origin,
    args: clean(a.argFields ? a.argFields.map((f) => `${f.name}${f.required === false ? '?' : ''}: ${f.type}`).join(', ') || 'none' : a.args),
    ...(a.argFields ? { argFields: a.argFields } : {}),
    ...(argKeysOf(a) ? { argKeys: argKeysOf(a) } : {}),
    result: clean(a.resultFields ? a.resultFields.map((f) => `${f.name}: ${f.type}`).join(', ') : a.result),
    notes: clean(a.notes ?? ''),
    ...(a.confirm ? { confirm: true } : {}),
    requiredGrant: { capability: 'dispatch', entry: a.name, ...(EXTRA[a.name] ? { also: EXTRA[a.name] } : {}) },
    topic: topics.includes(a.name),
  }));

  const supporting = i.interfaces.map((t) => ({ name: t.name, ...(t.doc ? { doc: clean(t.doc) } : {}), fields: t.members.map((m) => member(m)) }));

  return {
    schema: 'nexus.catalog/1',
    note: 'Generated by sdk/scripts/gen-reference.mjs from the SDK source. Do not edit by hand. Read it instead of guessing: a component, prop, enum value, icon, action or grant that is not here does not exist.',
    sdk: { package: '@hello-nexus/sdk', version: i.sdkVersion, protocol: i.protocol },
    versioning: { baselineNexusVersion: SCHEMA.BASELINE_NEXUS_VERSION, nextRelease: SCHEMA.NEXT_RELEASE, valueFloors: SCHEMA.VALUE_SINCE, rule: 'An entry with a `since` field does not exist in older hosts and renders nothing there. Set manifest `min_nexus_version` to the highest `since` of everything the app uses.' },
    tones: i.tones,
    colorRule: 'A `color` kind prop takes a tone token or a raw `#rgb` / `#rrggbb` hex string. A `tone` kind prop takes the tokens only.',
    components,
    supportingTypes: supporting,
    icons: i.icons,
    iconRule: 'Props flagged `iconName` and the `icon` field of option, tab and segment items take one of these lowercase names.',
    sensors: { families: readSensorFamilies(i.paths.sensorFlatten), idShape: '<family>.<hardware path>.<sensor>, for example cpu.intelcpu.0.temperature.0; ids differ per machine, so grant and read by glob', grant: 'capabilities["sensors.read"] lists glob patterns; `*` matches any run of characters' },
    hooks,
    dispatchActions,
    topics: topics.map((t) => ({ name: t, requiredGrant: { capability: 'dispatch', entry: t }, hook: 'useTopic' })),
    manifest: {
      schemaIds: SCHEMA.SCHEMA_IDS,
      fields: SCHEMA.MANIFEST_FIELDS.map((f) => ({ ...f, description: clean(f.description) })),
      capabilities: SCHEMA.CAPABILITY_FIELDS.map((f) => ({ ...f, description: clean(f.description) })),
      surfaces: SCHEMA.KNOWN_SURFACES,
      legacySurfaces: SCHEMA.LEGACY_SURFACES,
      sizes: SCHEMA.KNOWN_SIZES,
      settingTypes: SCHEMA.SETTING_TYPES,
    },
    limits: Object.fromEntries(components.flatMap((c) => c.props.filter((p) => p.limits).map((p) => [`${c.name}.${p.name}`, p.limits]))),
    recipes: i.recipes,
  };
}
