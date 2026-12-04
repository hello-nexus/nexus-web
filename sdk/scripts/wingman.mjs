// Builds the Wingman widget authoring guide and the limits the service validator reads,
// from catalog.json plus docs/wingman/policy.json and template.md. Called by gen-reference.mjs.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (p) => readFileSync(p, 'utf8');
const DASHES = new RegExp(`[${String.fromCharCode(0x2014, 0x2013, 0xb7)}]`, 'g');
const clean = (s) => s.replace(DASHES, '-');
const squash = (s) => s.replace(/\s+/g, ' ').trim();

function propText(p) {
  let t = p.name + (p.required ? '*' : '');
  if (p.kind === 'enum' && p.values) t += '=' + p.values.join('|');
  else if (p.kind === 'tone') t += '=tone';
  else if (p.kind === 'color') t += '=color';
  else if (p.iconName) t += '=icon';
  else if (p.kind === 'array' || p.kind === 'object' || p.kind === 'tuple') t += `=${p.type}`;
  else if (p.kind === 'union') t += `=${p.type}`;
  else if (p.kind !== 'string') t += `=${p.kind}`;
  return t;
}

function componentLines(cat, excluded) {
  const byCat = new Map();
  for (const c of cat.components) {
    if (excluded.has(c.name)) continue;
    const props = c.props.map(propText).join(', ');
    const ev = (c.events ?? []).map((e) => e.prop).join(', ');
    const line = `- ${c.name}(${props}${ev ? `; events ${ev}` : ''})${c.takesChildren ? ' takes children' : ''}: ${squash(c.purpose)}`;
    if (!byCat.has(c.category)) byCat.set(c.category, []);
    byCat.get(c.category).push(line);
  }
  return [...byCat].map(([k, v]) => `### ${k}\n${v.join('\n')}`).join('\n\n');
}

// Items of array and object props, as `Name { field*: type }`; * marks a required field.
function shapeText(f) {
  let t = f.name + (f.required ? '*' : '');
  if (f.kind === 'enum' && f.values) t += ': ' + f.values.join('|');
  else if (f.kind === 'tone') t += ': tone';
  else if (f.kind === 'color') t += ': color';
  else if (f.iconName) t += ': icon';
  else t += ': ' + f.type;
  return t;
}

function shapeLines(cat, excluded) {
  const byName = new Map(cat.supportingTypes.map((t) => [t.name, t]));
  const used = new Map();
  const walk = (node, owner) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { for (const n of node) walk(n, owner); return; }
    if (node.interface && !used.has(node.interface)) used.set(node.interface, owner);
    for (const v of Object.values(node)) walk(v, owner);
  };
  for (const c of cat.components) if (!excluded.has(c.name)) for (const p of c.props) walk(p, `${c.name}.${p.name}`);
  const fieldsOf = (name) => {
    const fromProp = (function find(node) {
      if (!node || typeof node !== 'object') return null;
      if (Array.isArray(node)) { for (const n of node) { const r = find(n); if (r) return r; } return null; }
      if (node.interface === name && node.fields) return node.fields;
      for (const v of Object.values(node)) { const r = find(v); if (r) return r; }
      return null;
    })(cat.components.map((c) => c.props));
    return fromProp ?? byName.get(name)?.fields ?? [];
  };
  return [...used].sort(([a], [b]) => a.localeCompare(b)).map(([name, owner]) => {
    const fields = fieldsOf(name);
    return `- ${name} { ${fields.map(shapeText).join(', ')} } (used by ${owner})`;
  }).join('\n');
}

function hookLines(cat, excluded) {
  return cat.hooks
    .filter((h) => !excluded.has(h.name) && h.name !== 'mount')
    .map((h) => `- ${h.signature}${h.requires ? ` [needs capability ${h.requires}]` : ''}: ${squash(h.description)}`)
    .join('\n');
}

function actionLines(cat, ceiling) {
  const by = new Map(cat.dispatchActions.map((a) => [a.name, a]));
  return ceiling.map((n) => {
    const a = by.get(n);
    if (!a) throw new Error(`wingman policy lists dispatch action "${n}" that is not in the catalog`);
    return `- ${a.name} (${a.kind}) args ${squash(a.args)} result ${squash(a.result)}${a.notes ? ` Note: ${squash(a.notes)}` : ''}`;
  }).join('\n');
}

const WITH_CAPS = ['sensors.read', 'net.fetch', 'dispatch', 'appData'];

// The create_widget fields for the recipe, taken from its manifest so they cannot drift from the code.
function exampleWith(sdkDir) {
  const m = JSON.parse(read(join(sdkDir, 'docs', 'guide', 'recipes', 'hand-written-sensor', 'manifest.json')));
  const caps = Object.fromEntries(Object.entries(m.capabilities).filter(([k]) => WITH_CAPS.includes(k)));
  return `with: sizes ${JSON.stringify(m.sizes)}, capabilities ${JSON.stringify(caps)}, settings ${JSON.stringify(m.settings)}`;
}

export function buildWingman(sdkDir, catalogText) {
  const cat = JSON.parse(catalogText);
  const policy = JSON.parse(read(join(sdkDir, 'docs', 'wingman', 'policy.json')));
  const excludedC = new Set(policy.excludedComponents);
  const excludedH = new Set(policy.excludedHooks);
  const names = new Set(cat.components.map((c) => c.name));
  for (const n of excludedC) if (!names.has(n)) throw new Error(`wingman policy excludes unknown component ${n}`);
  const recipe = read(join(sdkDir, 'docs', 'guide', 'recipes', 'hand-written-sensor', 'widget.mjs'));
  const secs = {
    components: componentLines(cat, excludedC),
    shapes: shapeLines(cat, excludedC),
    hooks: hookLines(cat, excludedH),
    actions: actionLines(cat, policy.dispatchCeiling),
    tones: cat.tones.join(' | '),
    icons: cat.icons.join(' '),
    'sensor-families': policy.sensorFamilies.join(', '),
    sizes: policy.sizes.join(', '),
    'setting-types': policy.settingTypes.join(', '),
    'dispatch-list': policy.dispatchCeiling.join(', '),
    'id-prefix': policy.idPrefix,
    'max-name': String(policy.maxNameChars),
    'max-description': String(policy.maxDescriptionChars),
    'max-list': String(policy.maxListEntries),
    'max-settings': String(policy.maxSettings),
    'max-options': String(policy.maxSelectOptions),
    'max-label': String(policy.maxSettingLabelChars),
    'example-sensor-with': exampleWith(sdkDir),
    'max-code-kib': String(policy.maxCodeBytes / 1024),
    'max-renders': String(policy.render.maxRendersPerJob),
    'example-sensor': recipe.trimEnd(),
    'sdk-version': cat.sdk.version,
  };
  const template = read(join(sdkDir, 'docs', 'wingman', 'template.md'));
  const guide = clean(template.replace(/\{\{([\w-]+)\}\}/g, (_m, k) => {
    if (!(k in secs)) throw new Error(`wingman template: unknown placeholder {{${k}}}`);
    return secs[k];
  }));
  const limits = {
    schema: 'nexus.wingman-limits/1',
    note: 'Generated by sdk/scripts/gen-reference.mjs from catalog.json and policy.json. Do not edit by hand.',
    sdkVersion: cat.sdk.version,
    idPrefix: policy.idPrefix,
    sizes: policy.sizes,
    maxNameChars: policy.maxNameChars,
    maxDescriptionChars: policy.maxDescriptionChars,
    maxListEntries: policy.maxListEntries,
    maxSettings: policy.maxSettings,
    maxSelectOptions: policy.maxSelectOptions,
    maxSettingLabelChars: policy.maxSettingLabelChars,
    maxCodeBytes: policy.maxCodeBytes,
    render: policy.render,
    sensorFamilies: policy.sensorFamilies,
    settingTypes: policy.settingTypes,
    dispatchAllowed: policy.dispatchCeiling,
    components: cat.components.map((c) => c.name).filter((n) => !excludedC.has(n)),
    excludedComponents: policy.excludedComponents,
  };
  return { guide: guide.replace(/\n+$/, '') + '\n', limits: JSON.stringify(limits, null, 2) + '\n' };
}
