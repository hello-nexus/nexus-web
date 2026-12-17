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

// Every supporting type an offered component's props or event payloads name, and the types those
// types name in turn, as `- Name: doc` followed by one `field*: type - doc` row per field (* = required).
function shapeText(f) {
  let t = f.name + (f.required ? '*' : '');
  if (f.kind === 'enum' && f.values) t += ': ' + f.values.join('|');
  else if (f.kind === 'tone') t += ': tone';
  else if (f.kind === 'color') t += ': color';
  else if (f.iconName) t += ': icon';
  else t += ': ' + f.type;
  return f.doc ? `${t} - ${squash(f.doc)}` : t;
}

export function shapeNames(cat, excluded) {
  const byName = new Map(cat.supportingTypes.map((t) => [t.name, t]));
  const mentions = (text) => [...byName.keys()].filter((n) => new RegExp(`\\b${n}\\b`).test(text));
  const found = new Set(mentions(JSON.stringify(cat.components.filter((c) => !excluded.has(c.name)).map((c) => [c.props, c.events]))));
  const queue = [...found];
  while (queue.length) {
    for (const n of mentions(JSON.stringify(byName.get(queue.pop()).fields.map((f) => f.type)))) {
      if (!found.has(n)) { found.add(n); queue.push(n); }
    }
  }
  return cat.supportingTypes.map((t) => t.name).filter((n) => found.has(n));
}

function shapeLines(cat, excluded) {
  const byName = new Map(cat.supportingTypes.map((t) => [t.name, t]));
  return shapeNames(cat, excluded).map((name) => {
    const t = byName.get(name);
    return [`- ${name}${t.doc ? `: ${squash(t.doc)}` : ''}`, ...t.fields.map((f) => `  ${shapeText(f)}`)].join('\n');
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

// The on-demand sections: the plan in docs/wingman/guide-plan.json names them; the text comes
// from the same catalog sections the core used to inline.
function actionGroupOf(name) { return name.split('.')[0]; }

function planSections(plan, policy, cat, secs, sdkVersion) {
  const placed = new Map();
  const out = [];
  for (const def of plan.sections) {
    let body;
    let names = [];
    if (def.actionGroups) {
      names = policy.dispatchCeiling.filter((n) => def.actionGroups.includes(actionGroupOf(n)));
      for (const n of names) {
        if (placed.has(n)) throw new Error(`wingman guide plan: action ${n} lands in both ${placed.get(n)} and ${def.name}`);
        placed.set(n, def.name);
      }
      body = `DISPATCH ACTIONS YOU MAY DECLARE (declare names in capabilities.dispatch, call with SDK.useDispatch() or SDK.useHostAction)\nEach result below is the data useHostAction and useTopic give you. await dispatch(...) wraps it: { ok: true, result } on success, { ok: false, error } or null on failure.\n${actionLines(cat, names)}`;
    } else if (def.name === 'shapes') {
      body = `OBJECT SHAPES (every item, option, row and payload type the components take; one row per field)\nField names are exact and a field not listed here does not exist: a tab is { key, label }, never { value, label }. A * field is required. An item missing a required field renders nothing or breaks the component.\n${secs.shapes}`;
    } else throw new Error(`wingman guide plan: section ${def.name} has no content source`);
    const text = clean(`NEXUS WIDGET AUTHORING GUIDE FOR WINGMAN, SECTION ${def.name} (SDK ${sdkVersion})\n\n${body}`).replace(/\n+$/, '') + '\n';
    out.push({ name: def.name, summary: def.summary, actions: names, text });
  }
  const missing = policy.dispatchCeiling.filter((n) => !placed.has(n));
  if (missing.length) throw new Error(`wingman guide plan: no actions section holds ${missing.join(', ')}`);
  return out;
}

const WITH_CAPS = ['sensors.read', 'net.fetch', 'dispatch', 'appData'];

// The create_widget fields for the recipe, taken from its manifest so they cannot drift from the code.
function exampleWith(sdkDir) {
  const m = JSON.parse(read(join(sdkDir, 'docs', 'guide', 'recipes', 'hand-written-sensor', 'manifest.json')));
  const caps = Object.fromEntries(Object.entries(m.capabilities).filter(([k]) => WITH_CAPS.includes(k)));
  return `with: sizes ${JSON.stringify(m.sizes)}, capabilities ${JSON.stringify(caps)}, settings ${JSON.stringify(m.settings)}`;
}

// During a render only reads that carry no personal data run live; a stand-in replaces the rest.
function liveActions(cat, policy) {
  const reads = policy.dispatchCeiling.filter((n) => cat.dispatchActions.find((a) => a.name === n)?.kind === 'read');
  for (const n of Object.keys(policy.renderStandIns)) {
    if (!reads.includes(n)) throw new Error(`wingman policy gives a render stand-in to ${n}, which is not a read action in the dispatch ceiling`);
  }
  return reads.filter((n) => !(n in policy.renderStandIns));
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
  const plan = JSON.parse(read(join(sdkDir, 'docs', 'wingman', 'guide-plan.json')));
  const sections = planSections(plan, policy, cat, secs, cat.sdk.version);
  secs['section-index'] = sections
    .map((x) => `- ${x.name}: ${x.summary}${x.actions.length ? `. Actions: ${x.actions.join(', ')}` : ''}`)
    .join('\n');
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
    render: { ...policy.render, liveActions: liveActions(cat, policy), standIns: policy.renderStandIns },
    sensorFamilies: policy.sensorFamilies,
    settingTypes: policy.settingTypes,
    dispatchAllowed: policy.dispatchCeiling,
    dispatchReads: policy.dispatchCeiling.filter((n) => cat.dispatchActions.find((a) => a.name === n)?.kind === 'read'),
    components: cat.components.map((c) => c.name).filter((n) => !excludedC.has(n)),
    excludedComponents: policy.excludedComponents,
    guide: { coreMaxBytes: plan.coreMaxBytes, sectionMaxBytes: plan.sectionMaxBytes },
  };
  const bundle = {
    schema: 'nexus.wingman-guide-sections/1',
    note: 'Generated by sdk/scripts/gen-reference.mjs from catalog.json, policy.json and guide-plan.json. Do not edit by hand.',
    sections: sections.map(({ name, summary, text }) => ({ name, summary, text })),
  };
  return {
    guide: guide.replace(/\n+$/, '') + '\n',
    limits: JSON.stringify(limits, null, 2) + '\n',
    sections: JSON.stringify(bundle, null, 2) + '\n',
  };
}
