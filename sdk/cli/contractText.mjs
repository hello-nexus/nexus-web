// Wording and lookup tables shared by `nexus-app validate` (sdk/cli/validate.mjs) and the host's runtime
// prop check (src/sandbox/propContract.ts), so a diagnostic reads the same from either.

function lev(a, b) {
  const m = a.length, n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}

/** The candidate nearest to `name`, or undefined when none is plausibly a typo of it. */
export function closest(name, candidates) {
  const n = String(name).toLowerCase();
  let best, bd = Infinity;
  for (const c of candidates) {
    const d = c.toLowerCase() === n ? 0 : lev(n, c.toLowerCase());
    if (d < bd) { bd = d; best = c; }
  }
  return bd <= Math.max(2, Math.floor(n.length / 3)) ? best : undefined;
}

export const q = (s) => '`' + s + '`';
export const oneOf = (xs, max = 14) => (xs.length > max ? `${xs.slice(0, max).join(', ')}, ...` : xs.join(', '));
export const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

// Reflex names mapped to the SDK's own; a target a component lacks is ignored.
export const PROP_ALIASES = {
  onClick: 'onPress', onTap: 'onPress', onPressed: 'onPress',
  color: 'tone', colour: 'tone', fontSize: 'size', fontWeight: 'weight', textAlign: 'align',
  onInput: 'onValueChange', onSubmit: 'onEnter', onBlur: 'onLeave', onFocus: 'onFocused',
  text: 'value', content: 'value', isDisabled: 'disabled', isOpen: 'open', onClose: 'onCancel',
  title: 'label', percent: 'value', progress: 'value', current: 'value',
  items: 'options', choices: 'options', onSelect: 'onChange', onToggle: 'onChange',
};
export const NO_STYLE = ['style', 'className', 'class', 'css', 'sx', 'id', 'dangerouslySetInnerHTML'];
export const NO_STYLE_FIX = 'there is no style, className or raw DOM: layout and color come from props such as `gap`, `padding`, `align`, `grow` and `tone`';

export const DOM_TO_SDK = {
  div: 'Stack', section: 'Section', header: 'Stack', footer: 'Stack', main: 'Stack', nav: 'Stack', ul: 'Stack', ol: 'Stack', li: 'Stack',
  span: 'Text', p: 'Text', h1: 'Text', h2: 'Text', h3: 'Text', h4: 'Text', label: 'Text', a: 'Text (with `href`)',
  button: 'Button', img: 'Image', input: 'Input', select: 'Select', video: 'Video', canvas: 'Canvas', svg: 'Canvas', hr: 'Divider', br: 'Spacer',
};

export const NAMED_COLORS = {
  red: '#ff0000', green: '#00aa00', blue: '#0000ff', white: '#ffffff', black: '#000000', yellow: '#ffdd00',
  orange: '#ff8800', purple: '#8800ff', pink: '#ff66aa', cyan: '#00ddff', gray: '#808080', grey: '#808080',
};

// ---- one value check for both callers ---------------------------------------------------
//
// `nexus-app validate` reads literals out of source and the host reads live values, but both ask the same
// question of the same catalog spec, so the answer comes from this code. A caller describes a value as a
// literal `{ t, v?, raw?, node? }` (t is string, number, boolean, null, array, object or function) and
// supplies a host with `emit`, `elements`, `entries`, `opaque` and optionally `limits`.

const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g;

/** An author-controlled string as it may appear in text the model reads: control characters flattened, length capped. */
export function clip(s, max = 40) {
  const t = String(s).replace(CONTROL, ' ');
  return t.length > max ? `${t.slice(0, max)}...` : t;
}

export function accepts(spec, lit, tones) {
  switch (spec.kind) {
    case 'enum': return lit.t === 'string' && spec.values.includes(lit.v);
    case 'tone': return lit.t === 'string' && tones.has(lit.v);
    case 'color': return lit.t === 'string' && (tones.has(lit.v) || HEX.test(lit.v));
    case 'string': case 'number': case 'boolean': return lit.t === spec.kind;
    case 'array': case 'tuple': return lit.t === 'array';
    case 'object': return lit.t === 'object';
    case 'function': return lit.t === 'function';
    case 'union': return spec.of.some((o) => accepts(o, lit, tones));
    default: return true;
  }
}

export function expectedText(spec, tones) {
  switch (spec.kind) {
    case 'enum': return `one of ${spec.values.map((v) => `"${v}"`).join(', ')}`;
    case 'tone': return `a tone token (${oneOf([...tones], 6)})`;
    case 'color': return 'a tone token or a #rgb / #rrggbb color';
    case 'array': case 'tuple': return 'an array';
    case 'object': return 'an object';
    case 'union': return spec.of.map((o) => expectedText(o, tones)).join(' or ');
    default: return `a ${spec.kind}`;
  }
}

export const showLit = (lit) => (lit.t === 'string' ? `"${clip(lit.v)}"` : lit.t === 'array' || lit.t === 'object' || lit.t === 'function' ? `a ${lit.t}` : String(lit.v));

/**
 * Checks one literal against its spec. `env` is `{ tones: Set, icons: Set, iconList: string[] }`.
 * Every issue goes to `host.emit(code, message, fix, node, key)`; `key` names the problem without the offending value.
 */
export function checkSpec(env, spec, lit, label, host) {
  if (!lit || lit.t === 'null') return;
  const { tones, icons, iconList } = env;
  const node = lit.node;
  if (lit.t === 'function' && !['function', 'any', 'node'].includes(spec.kind)) {
    host.emit('function-prop', `${label} cannot take a function: functions cannot cross to the host`, spec.kind === 'enum' ? `pass one of ${spec.values.map(q).join(', ')} instead` : 'pass a plain value (string, number, boolean, array or object)', node, `function-prop|${label}`);
    return;
  }
  if (spec.iconName && lit.t === 'string') {
    if (!icons.has(lit.v)) {
      const c = closest(lit.v, iconList);
      host.emit('unknown-icon', `${label} "${clip(lit.v)}" is not an icon name`, c ? `did you mean ${q(c)}?` : 'pick a name from the `icons` list in catalog.json', node, `unknown-icon|${label}`);
    }
    return;
  }
  if (!accepts(spec, lit, tones)) {
    if (spec.kind === 'enum' && lit.t === 'string') {
      const c = closest(lit.v, spec.values);
      host.emit('bad-enum', `${label} "${clip(lit.v)}" is not valid. Allowed: ${spec.values.join(', ')}`, c ? `did you mean ${q(c)}?` : `use one of ${spec.values.map(q).join(', ')}`, node, `bad-enum|${label}`);
    } else if ((spec.kind === 'color' || spec.kind === 'tone' || (spec.kind === 'union' && spec.of.some((o) => o.kind === 'color'))) && lit.t === 'string') {
      const norm = lit.v.toLowerCase().replace(/[_\s]+/g, '-');
      const c = [...tones].find((t) => t.toLowerCase() === norm);
      const hex = NAMED_COLORS[norm];
      host.emit('bad-color', `${label} "${clip(lit.v)}" is not a tone token or hex color`, c ? `did you mean ${q(c)}?` : hex ? `named colors do nothing; use ${q(hex)}, or a token (${oneOf([...tones], 8)})` : `use a token (${oneOf([...tones], 8)}) or a #rrggbb hex color; named colors and rgb() do nothing`, node, `bad-color|${label}`);
    } else {
      let fix;
      if (spec.kind === 'number' && lit.t === 'string' && /^-?\d+(\.\d+)?$/.test(lit.v)) fix = `write it as a number: {${clip(lit.v)}}`;
      else if (spec.kind === 'boolean' && lit.t === 'string' && /^(true|false)$/.test(lit.v)) fix = `write it as a boolean: {${lit.v}}`;
      else if (spec.kind === 'string' && lit.t === 'number') fix = `write it as a string: "${lit.v}"`;
      else if (spec.kind === 'boolean' && lit.t === 'number') fix = 'use `true` or `false`';
      host.emit('bad-type', `${label} expects ${expectedText(spec, tones)}, got ${showLit(lit)}`, fix ?? `pass ${expectedText(spec, tones)}`, node, `bad-type|${label}`);
    }
    return;
  }
  host.limits?.(spec, lit, label);
  if (lit.t === 'array' && spec.kind === 'array') {
    if (spec.item) for (const el of host.elements(lit)) if (el) checkSpec(env, spec.item, el, `${label} entry`, host);
  } else if (lit.t === 'object' && spec.kind === 'object' && spec.fields) checkObjectSpec(env, spec, lit, label, host);
  else if (lit.t === 'object' && spec.kind === 'union') {
    const o = spec.of.find((x) => x.kind === 'object' && x.fields);
    if (o) checkObjectSpec(env, o, lit, label, host);
  }
}

/**
 * Wrong types and missing required fields are always reported. An extra field is reported only when the author
 * could have meant a field of the shape: it is a near miss of one (`labl`), the entry holds none of the shape's
 * fields, a required field is missing, or the entry is mostly unrecognised. Objects built from spread or computed
 * keys routinely carry extra data, so they are never called incomplete.
 */
function checkObjectSpec(env, spec, lit, label, host) {
  const fields = spec.fields;
  const names = fields.map((f) => f.name);
  const entries = host.entries(lit);
  const keys = entries.map((e) => e.key).filter((k) => k !== undefined);
  const opaque = host.opaque(lit);
  const known = keys.filter((k) => names.includes(k));
  const extras = entries.filter((e) => e.key !== undefined && !names.includes(e.key));
  const missing = opaque ? [] : fields.filter((f) => f.required && !keys.includes(f.name));
  for (const e of entries) {
    if (e.key === undefined) continue;
    const field = fields.find((f) => f.name === e.key);
    if (!field) {
      const c = closest(e.key, names);
      if (c || known.length === 0 || missing.length > 0 || extras.length > known.length) {
        host.emit('unknown-field', `${label} has no field ${q(clip(e.key))}`, c ? `did you mean ${q(c)}? Fields: ${names.join(', ')}` : `fields: ${names.join(', ')}`, e.node, `unknown-field|${label}|${clip(e.key)}`);
      }
    } else if (e.lit) checkSpec(env, field, e.lit, `${label}.${e.key}`, host);
  }
  for (const f of missing) host.emit('missing-field', `${label} is missing the required field ${q(f.name)}`, `add ${q(f.name)}`, lit.node, `missing-field|${label}|${f.name}`);
}
