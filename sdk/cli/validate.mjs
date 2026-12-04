// `nexus-app validate`: checks the manifest and, with the TypeScript compiler API, the source against catalog.json; static literals only.

import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, dirname, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as SCHEMA from './schema.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));

export function loadCatalog() {
  for (const p of [join(HERE, 'catalog.json'), join(HERE, '..', 'docs', 'catalog.json')]) {
    if (existsSync(p)) return JSON.parse(readFileSync(p, 'utf8'));
  }
  throw new Error('catalog.json was not found next to the CLI (expected cli/catalog.json or docs/catalog.json)');
}

const TS_RANGE = '>=5 <7';

export function loadTypeScript(appDir, bases = [import.meta.url, pathToFileURL(join(appDir, 'package.json')).href]) {
  let unsupported;
  for (const base of bases) {
    try {
      const t = createRequire(base)('typescript');
      const major = Number(String(t.version).split('.')[0]);
      if (major >= 5 && major < 7) return { ts: t };
      unsupported ??= t.version;
    } catch { /* try the next place */ }
  }
  return { ts: null, unsupported };
}

// ---- small helpers ----------------------------------------------------------------------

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

const q = (s) => '`' + s + '`';
const oneOf = (xs, max = 14) => (xs.length > max ? `${xs.slice(0, max).join(', ')}, ...` : xs.join(', '));
const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

// Mirrors the store's compareVersions (nexus-api): a prerelease precedes its release and prereleases compare as ASCII.
function parseVersion(v) {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/.exec(String(v));
  return m ? [Number(m[1]), Number(m[2]), Number(m[3]), m[4] ?? ''] : null;
}
const cmpVersion = (a, b) => {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i];
  if (a[3] === b[3]) return 0;
  if (!a[3]) return 1;
  if (!b[3]) return -1;
  return a[3] < b[3] ? -1 : 1;
};

/** Glob match with `*` as any run of characters, case-insensitive: the rule the host applies to sensor grants. */
export function globMatch(pattern, text) {
  const p = pattern.toLowerCase(), t = text.toLowerCase();
  let pi = 0, ti = 0, star = -1, mark = 0;
  while (ti < t.length) {
    if (pi < p.length && p[pi] !== '*' && p[pi] === t[ti]) { pi++; ti++; }
    else if (pi < p.length && p[pi] === '*') { star = pi++; mark = ti; }
    else if (star !== -1) { pi = star + 1; ti = ++mark; }
    else return false;
  }
  while (pi < p.length && p[pi] === '*') pi++;
  return pi === p.length;
}

// Reflex names mapped to the SDK's own; a target a component lacks is ignored.
export const PROP_ALIASES = {
  onClick: 'onPress', onTap: 'onPress', onPressed: 'onPress',
  color: 'tone', colour: 'tone', fontSize: 'size', fontWeight: 'weight', textAlign: 'align',
  onInput: 'onValueChange', onSubmit: 'onEnter', onBlur: 'onLeave', onFocus: 'onFocused',
  text: 'value', content: 'value', isDisabled: 'disabled', isOpen: 'open', onClose: 'onCancel',
  title: 'label', percent: 'value', progress: 'value', current: 'value',
  items: 'options', choices: 'options', onSelect: 'onChange', onToggle: 'onChange',
};
const NO_STYLE = ['style', 'className', 'class', 'css', 'sx', 'id', 'dangerouslySetInnerHTML'];
const NO_STYLE_FIX = 'there is no style, className or raw DOM: layout and color come from props such as `gap`, `padding`, `align`, `grow` and `tone`';

const DOM_TO_SDK = {
  div: 'Stack', section: 'Section', header: 'Stack', footer: 'Stack', main: 'Stack', nav: 'Stack', ul: 'Stack', ol: 'Stack', li: 'Stack',
  span: 'Text', p: 'Text', h1: 'Text', h2: 'Text', h3: 'Text', h4: 'Text', label: 'Text', a: 'Text (with `href`)',
  button: 'Button', img: 'Image', input: 'Input', select: 'Select', video: 'Video', canvas: 'Canvas', svg: 'Canvas', hr: 'Divider', br: 'Spacer',
};

// Ids under `local.` can only be side-loaded or Wingman apps, which the service blocks from Nexus cloud hosts; any other id may be a first-party app.
const cloudSeverity = (id) => (typeof id === 'string' && id.startsWith('local.') ? 'error' : 'warning');
const cloudMessage = (what, sev) => (sev === 'error' ? `${what} is a Nexus cloud host; a local or Wingman app is blocked from it` : `${what} is a Nexus cloud host; only first-party Marketplace apps may reach it, and the service blocks every other app`);
const CLOUD_FIX = 'remove it, and use a third-party API with the user\'s own token in a `string` setting, unless this is a first-party app';

const NAMED_COLORS = {
  red: '#ff0000', green: '#00aa00', blue: '#0000ff', white: '#ffffff', black: '#000000', yellow: '#ffdd00',
  orange: '#ff8800', purple: '#8800ff', pink: '#ff66aa', cyan: '#00ddff', gray: '#808080', grey: '#808080',
};

// ---- the report -------------------------------------------------------------------------

class Report {
  constructor() { this.items = []; }
  add(severity, code, message, fix, loc) {
    this.items.push({ severity, code, message, ...(fix ? { fix } : {}), ...(loc ?? {}) });
  }
  error(code, message, fix, loc) { this.add('error', code, message, fix, loc); }
  warn(code, message, fix, loc) { this.add('warning', code, message, fix, loc); }
}

// ---- manifest ---------------------------------------------------------------------------

function checkManifest(dir, catalog, r) {
  const f = { file: 'manifest.json' };
  const mPath = join(dir, 'manifest.json');
  if (!existsSync(mPath)) { r.error('missing-manifest', 'missing manifest.json', 'run `nexus-app new <dir>` for a starter manifest, or copy one from a recipe', f); return null; }
  let m;
  try { m = JSON.parse(readFileSync(mPath, 'utf8')); } catch (e) {
    r.error('bad-json', `manifest.json is not valid JSON: ${e.message}`, 'fix the JSON syntax (no trailing commas, no comments, double quotes)', f);
    return null;
  }
  if (m === null || typeof m !== 'object' || Array.isArray(m)) { r.error('bad-json', 'manifest.json must hold one JSON object', undefined, f); return null; }

  if (!SCHEMA.SCHEMA_IDS.includes(m.schema)) r.error('bad-schema', 'manifest.schema must be "nexus.app/1"; the host skips any other value', 'set `"schema": "nexus.app/1"`', f);
  if (!SCHEMA.isValidAppId(m.id)) r.error('bad-id', 'manifest.id must be a reverse-DNS string (e.g. com.you.myapp): lowercase letters, digits, dots and hyphens, starting with a letter', 'for example `"id": "com.yourname.myapp"`', f);
  if (typeof m.name !== 'string' || !m.name) r.error('missing-name', 'manifest.name is required', 'add `"name": "My App"`', f);
  if (typeof m.version !== 'string' || !/^\d+\.\d+\.\d+/.test(m.version)) r.error('bad-version', 'manifest.version must be semver (e.g. 0.1.0)', 'set `"version": "0.1.0"`', f);
  if (m.runtime !== 'sdk') r.error('bad-runtime', 'manifest.runtime must be "sdk"; the host skips an app without it', 'add `"runtime": "sdk"`', f);
  if (m.page != null && typeof m.page !== 'boolean') r.error('bad-type', 'manifest.page must be a boolean', 'use `true` or `false`', f);

  const surfaces = new Set(catalog.manifest.surfaces);
  const legacy = new Set(catalog.manifest.legacySurfaces);
  if (m.surfaces != null) {
    if (!Array.isArray(m.surfaces)) r.error('bad-type', 'manifest.surfaces must be an array', 'use `"surfaces": ["desktop", "phone"]`', f);
    else for (const x of m.surfaces) {
      if (typeof x !== 'string') r.error('bad-type', 'manifest.surfaces entries must be strings', undefined, f);
      else if (!legacy.has(x) && !surfaces.has(x)) {
        const c = closest(x, [...surfaces]);
        r.warn('unknown-surface', `unknown surface "${x}" (known: ${[...surfaces].join(', ')})`, c ? `did you mean ${q(c)}?` : 'use one of the known surfaces, or drop `surfaces` to allow every panel', f);
      }
    }
  }
  const sizes = new Set(catalog.manifest.sizes);
  if (m.sizes != null) {
    if (!Array.isArray(m.sizes)) r.error('bad-type', 'manifest.sizes must be an array', 'use `"sizes": ["2x2", "4x2"]`', f);
    else for (const x of m.sizes) {
      if (typeof x !== 'string') r.error('bad-type', 'manifest.sizes entries must be strings', undefined, f);
      else if (!sizes.has(x)) {
        const c = closest(x, [...sizes]);
        r.error('unknown-size', `unknown size "${x}" (known: ${[...sizes].join(', ')})`, c ? `did you mean ${q(c)}? Known sizes: ${[...sizes].join(', ')}` : `use one of: ${[...sizes].join(', ')}`, f);
      }
    }
  }
  if (m.default_size != null && Array.isArray(m.sizes) && !m.sizes.includes(m.default_size)) {
    r.error('bad-default-size', `manifest.default_size "${m.default_size}" is not one of manifest.sizes`, `add "${m.default_size}" to \`sizes\`, or set \`default_size\` to one of ${m.sizes.map(q).join(', ')}`, f);
  }
  if (m.grid_sizes != null) {
    if (!Array.isArray(m.grid_sizes)) r.error('bad-type', 'manifest.grid_sizes must be an array', undefined, f);
    else if (Array.isArray(m.sizes)) for (const x of m.grid_sizes) {
      if (!m.sizes.includes(x)) r.error('bad-grid-size', `manifest.grid_sizes entry "${x}" is not one of manifest.sizes`, `add "${x}" to \`sizes\`, or remove it from \`grid_sizes\``, f);
    }
  }
  if (m.freeform != null && typeof m.freeform !== 'boolean') r.error('bad-type', 'manifest.freeform must be a boolean', undefined, f);
  if (m.listed != null && typeof m.listed !== 'boolean') r.error('bad-type', 'manifest.listed must be a boolean', undefined, f);
  if (m.min_nexus_version != null && !parseVersion(m.min_nexus_version)) r.warn('bad-min-version', `manifest.min_nexus_version "${m.min_nexus_version}" is not a version`, 'use a version such as "3.1.11"', f);

  if (m.renderers != null) {
    if (!Array.isArray(m.renderers) || m.renderers.some((x) => typeof x !== 'string')) r.error('bad-type', 'manifest.renderers must be a string array', undefined, f);
    else for (const x of m.renderers) {
      const rel = x.replace(/\\/g, '/');
      if (rel.startsWith('/') || rel.split('/').includes('..')) r.error('bad-renderer-path', `manifest.renderers entry "${x}" must be a path inside the app`, 'use a bundle-relative path such as "renderer.mjs"', f);
      else if (!existsSync(join(dir, rel)) && !(rel === 'renderer.mjs' && existsSync(join(dir, 'renderer.ts')))) r.error('missing-renderer', `manifest.renderers entry "${x}" does not exist (run \`nexus-app build\`)`, 'run `nexus-app build .` to produce it from renderer.ts', f);
    }
  }

  const families = catalog.sensors.families;
  const actions = new Set(catalog.dispatchActions.map((a) => a.name));
  const known = [...SCHEMA.ARRAY_CAPS, ...SCHEMA.BOOL_CAPS, 'code'];
  if (m.capabilities != null) {
    if (typeof m.capabilities !== 'object' || Array.isArray(m.capabilities)) r.error('bad-type', 'manifest.capabilities must be an object', undefined, f);
    else for (const [k, v] of Object.entries(m.capabilities)) {
      if (SCHEMA.ARRAY_CAPS.includes(k)) {
        if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) { r.error('bad-capability', `capability "${k}" must be a string array`, `use \`"${k}": []\` for none, or list entries`, f); continue; }
        if (k === 'net.fetch') {
          for (const h of v) {
            if (/[/:\s]/.test(h)) r.error('bad-net-host', `net.fetch entry "${h}" must be a bare host name, not a URL`, `use \`${h.replace(/^[a-z]+:\/\//i, '').split(/[/:]/)[0]}\``, f);
            else if (SCHEMA.FORBIDDEN_HOST_SUFFIXES.some((s) => h === s || h.endsWith('.' + s))) r.add(cloudSeverity(m.id), 'cloud-host', cloudMessage(`net.fetch entry "${h}"`, cloudSeverity(m.id)), CLOUD_FIX, f);
          }
        } else if (k === 'sensors.read') {
          for (const g of v) {
            const fam = g.split('.')[0];
            if (fam && !fam.includes('*') && !families.includes(fam.toLowerCase())) {
              const c = closest(fam, families);
              r.warn('unknown-sensor-family', `sensors.read entry "${g}" starts with "${fam}", which is not a sensor family`, c ? `did you mean ${q(c + g.slice(fam.length))}? Families: ${families.join(', ')}` : `families: ${families.join(', ')}. Fans are readings under motherboard.* and gpu.*`, f);
            }
          }
        } else if (k === 'dispatch') {
          for (const a of v) {
            if (!actions.has(a)) {
              const c = closest(a, [...actions]);
              r.warn('unknown-action', `dispatch entry "${a}" is not a known host action`, c ? `did you mean ${q(c)}?` : `known actions: ${oneOf([...actions], 20)}`, f);
            }
          }
        } else if (k === 'mediaImport') {
          for (const p of v) if (!p.startsWith('/')) r.warn('bad-media-path', `mediaImport entry "${p}" should be a service route path starting with "/"`, `use "/${p}"`, f);
        }
      } else if (SCHEMA.BOOL_CAPS.includes(k)) {
        if (typeof v !== 'boolean') r.error('bad-capability', `capability "${k}" must be a boolean`, `use \`"${k}": true\` or \`false\``, f);
      } else if (k === 'code') {
        if (v !== 'worker') r.warn('bad-code', 'capability "code" is usually "worker"', 'set `"code": "worker"`', f);
      } else {
        const c = closest(k, known);
        r.warn('unknown-capability', `unknown capability "${k}"`, c ? `did you mean ${q(c)}?` : `known capabilities: ${known.join(', ')}`, f);
      }
    }
  }

  if (m.settings != null) {
    if (!Array.isArray(m.settings)) r.error('bad-type', 'manifest.settings must be an array', undefined, f);
    else {
      const seen = new Set();
      const sensorGrants = Array.isArray(m.capabilities?.['sensors.read']) ? m.capabilities['sensors.read'] : [];
      m.settings.forEach((s, i) => {
        if (s == null || typeof s !== 'object' || Array.isArray(s)) { r.error('bad-setting', `settings[${i}] must be an object`, undefined, f); return; }
        if (typeof s.key !== 'string' || !s.key) r.error('bad-setting', `settings[${i}].key is required`, 'add a unique `key` the app reads with `useSettings()`', f);
        else if (seen.has(s.key)) r.error('duplicate-setting', `settings[${i}].key "${s.key}" is used twice`, 'give each setting its own key', f);
        else seen.add(s.key);
        if (typeof s.type !== 'string' || !s.type) { r.error('bad-setting', `settings[${i}].type is required`, `use one of: ${SCHEMA.SETTING_TYPES.join(', ')}`, f); return; }
        if (typeof s.label !== 'string' || !s.label) r.warn('setting-no-label', `settings[${i}].label is missing`, 'add a short `label` for the settings pane', f);
        if (!SCHEMA.SETTING_TYPES.includes(s.type)) {
          const c = closest(s.type, SCHEMA.SETTING_TYPES);
          r.error('bad-setting-type', `settings[${i}].type "${s.type}" is not a setting type`, c ? `did you mean ${q(c)}? Types: ${SCHEMA.SETTING_TYPES.join(', ')}` : `use one of: ${SCHEMA.SETTING_TYPES.join(', ')}`, f);
          return;
        }
        if (s.default === undefined) r.warn('setting-no-default', `settings[${i}] "${s.key}" has no default`, 'always set `default`: a setting the user has not touched reads as its default', f);
        else {
          const want = { number: 'number', boolean: 'boolean' }[s.type] ?? 'string';
          if (typeof s.default !== want) r.error('bad-setting-default', `settings[${i}] "${s.key}" is a ${s.type} setting, so its default must be a ${want}`, `change \`default\` to a ${want}`, f);
          else if (s.type === 'number') {
            if (typeof s.min === 'number' && s.default < s.min) r.error('bad-setting-default', `settings[${i}] "${s.key}" default ${s.default} is below min ${s.min}`, `set \`default\` to at least ${s.min}`, f);
            if (typeof s.max === 'number' && s.default > s.max) r.error('bad-setting-default', `settings[${i}] "${s.key}" default ${s.default} is above max ${s.max}`, `set \`default\` to at most ${s.max}`, f);
          }
        }
        if (s.type === 'select' || s.type === 'icon-select') {
          if (!Array.isArray(s.options) || s.options.length === 0 || s.options.some((o) => typeof o !== 'string')) r.error('bad-setting-options', `settings[${i}] "${s.key}" needs \`options\`, a non-empty string array`, 'add `"options": ["a", "b"]`', f);
          else if (typeof s.default === 'string' && !s.options.includes(s.default)) r.error('bad-setting-default', `settings[${i}] "${s.key}" default "${s.default}" is not one of its options`, `use one of ${s.options.map(q).join(', ')}`, f);
        }
        if (s.type === 'icon-select' && Array.isArray(s.optionIcons)) {
          const icons = new Set(catalog.icons);
          for (const ic of s.optionIcons) if (typeof ic === 'string' && !icons.has(ic)) r.error('unknown-icon', `settings[${i}] optionIcons "${ic}" is not an icon name`, closest(ic, catalog.icons) ? `did you mean ${q(closest(ic, catalog.icons))}?` : 'see the icon list in catalog.json', f);
        }
        if (s.type === 'sensor') {
          if (sensorGrants.length === 0) r.error('missing-capability', `settings[${i}] "${s.key}" is a sensor picker, but the manifest grants no sensors`, 'add `"sensors.read": ["cpu.*"]` (globs of the sensors the picker may list) to capabilities', f);
          else if (typeof s.default === 'string' && s.default && !sensorGrants.some((g) => globMatch(g, s.default))) r.warn('setting-outside-grant', `settings[${i}] "${s.key}" default "${s.default}" is not covered by sensors.read`, `add ${q(grantFor(s.default))} to \`sensors.read\``, f);
        }
      });
    }
  }
  return m;
}

function grantFor(sensorId) {
  const fam = sensorId.split('.')[0];
  return fam && !fam.includes('*') ? `${fam}.*` : sensorId;
}

// ---- source -----------------------------------------------------------------------------

const RUNTIME_NS = { UI: 'ui', SDK: 'sdk', React: 'react', JsxRuntime: 'jsx' };

function walk(ts, node, fn) {
  fn(node);
  ts.forEachChild(node, (c) => walk(ts, c, fn));
}

function collectSources(dir, ts, r) {
  const entryA = join(dir, 'index.tsx');
  const entryB = join(dir, 'widget.mjs');
  const files = [];
  const seen = new Set();
  const add = (path) => {
    if (seen.has(path) || !existsSync(path)) return;
    seen.add(path);
    const text = readFileSync(path, 'utf8');
    const kind = /\.tsx$/.test(path) ? ts.ScriptKind.TSX : /\.ts$/.test(path) ? ts.ScriptKind.TS : ts.ScriptKind.JS;
    const sf = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, kind);
    files.push({ path, rel: relative(dir, path), sf });
    for (const st of sf.statements) {
      if (!(ts.isImportDeclaration(st) || ts.isExportDeclaration(st)) || !st.moduleSpecifier || !ts.isStringLiteral(st.moduleSpecifier) || !st.moduleSpecifier.text.startsWith('.')) continue;
      const base = resolve(dirname(path), st.moduleSpecifier.text);
      for (const c of [base, `${base}.tsx`, `${base}.ts`, `${base}.jsx`, `${base}.js`, join(base, 'index.tsx'), join(base, 'index.ts')]) {
        if (existsSync(c) && !/[\\/]node_modules[\\/]/.test(c) && relative(dir, c) && !relative(dir, c).startsWith('..') && /\.(tsx?|jsx?)$/.test(c)) { add(c); break; }
      }
    }
  };
  let pathB = false;
  if (existsSync(entryA)) add(entryA);
  else if (existsSync(entryB)) { add(entryB); pathB = true; }
  else r.error('missing-entry', 'missing index.tsx (or widget.mjs for a hand-written app)', 'create index.tsx and call `mount(App)`, or copy a recipe', {});
  // The renderer runs in its own worker; it is scanned for forbidden hosts only.
  const renderer = join(dir, 'renderer.ts');
  const extra = existsSync(renderer) ? [renderer] : [];
  return { files, pathB, renderer: extra.map((p) => ({ path: p, rel: relative(dir, p), sf: ts.createSourceFile(p, readFileSync(p, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS) })) };
}

function analyze({ ts, catalog, manifest, r, files, pathB, renderer }) {
  const cloudSev = cloudSeverity(manifest?.id);
  const comps = new Map(catalog.components.map((c) => [c.name, c]));
  const compNames = [...comps.keys()];
  const hooks = new Map(catalog.hooks.map((h) => [h.name, h]));
  const hookNames = [...hooks.keys()];
  const typeNames = new Set(catalog.supportingTypes.map((t) => t.name));
  for (const c of comps.keys()) typeNames.add(`${c}Props`);
  const icons = new Set(catalog.icons);
  const tones = new Set(catalog.tones);
  const actions = new Map(catalog.dispatchActions.map((a) => [a.name, a]));
  const topics = new Map(catalog.topics.map((t) => [t.name, t]));
  const caps = manifest?.capabilities ?? {};
  const arr = (k) => (Array.isArray(caps[k]) ? caps[k] : []);
  const uses = []; // features that need a minimum Nexus version
  let mounted = false;
  const settingKeys = Array.isArray(manifest?.settings) ? manifest.settings.map((s) => s?.key).filter(Boolean) : null;

  const needVersion = (since, what, loc) => { if (since) uses.push({ since, what, loc }); };

  for (const file of files) {
    const { sf, rel } = file;
    const loc = (node) => {
      const { line, character } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
      return { file: rel, line: line + 1, column: character + 1 };
    };
    const err = (code, msg, fix, node) => r.error(code, msg, fix, loc(node));
    const warn = (code, msg, fix, node) => r.warn(code, msg, fix, loc(node));

    const unwrap = (n) => { while (n && (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isNonNullExpression(n) || ts.isSatisfiesExpression(n))) n = n.expression; return n; };

    // ---- pass 1: bindings
    const nsKind = new Map(); // local name -> 'ui' | 'sdk' | 'react' | 'runtime' | 'jsx'
    const uiLocal = new Map(); // local name -> catalog component name
    const sdkLocal = new Map(); // local name -> sdk export name
    const createElementLocal = new Set();
    const flagged = new Set(); // components already reported at their declaration
    const dispatchVars = new Set();
    const declared = new Set();

    const kindOf = (e) => {
      if (!e) return undefined;
      if (ts.isParenthesizedExpression(e) || ts.isNonNullExpression(e)) return kindOf(e.expression);
      if (ts.isIdentifier(e)) return nsKind.get(e.text);
      if (ts.isPropertyAccessExpression(e)) {
        const base = e.expression;
        if (e.name.text === '__nexusRuntime' && ts.isIdentifier(base) && ['globalThis', 'self', 'window'].includes(base.text)) return 'runtime';
        if (kindOf(base) === 'runtime' && RUNTIME_NS[e.name.text]) return RUNTIME_NS[e.name.text];
      }
      return undefined;
    };

    const bindUi = (imported, local, node) => {
      uiLocal.set(local, imported);
      if (comps.has(imported) || typeNames.has(imported)) return;
      flagged.add(local);
      const c = closest(imported, compNames);
      err('unknown-component', `unknown component ${q(imported)}`, c ? `did you mean ${q(c)}?` : `there is no such component; see catalog.json for the full list (${oneOf(compNames, 10)})`, node);
    };
    const bindSdk = (imported, local, node) => {
      sdkLocal.set(local, imported);
      if (hooks.has(imported)) return;
      if (comps.has(imported)) err('component-from-sdk', `${q(imported)} is a component, not an SDK export`, `import it from '@hello-nexus/sdk/ui'`, node);
      else if (/^[a-z]/.test(imported)) {
        const c = closest(imported, hookNames);
        err('unknown-export', `'@hello-nexus/sdk' has no export ${q(imported)}`, c ? `did you mean ${q(c)}?` : `exports: ${oneOf(hookNames, 24)}`, node);
      }
    };

    walk(ts, sf, (node) => {
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
        const mod = node.moduleSpecifier.text;
        const clause = node.importClause;
        if (pathB) { err('no-imports', 'a hand-written module must not use `import`: a worker has no import map', 'read React, UI and SDK from `globalThis.__nexusRuntime` instead', node); return; }
        if (/^react-dom(\/|$)/.test(mod)) { err('react-dom', '`react-dom` is not available to an app', 'render only components from `@hello-nexus/sdk/ui`', node); return; }
        if (!clause || clause.isTypeOnly) return;
        const named = clause.namedBindings;
        if (mod === '@hello-nexus/sdk/ui') {
          if (named && ts.isNamespaceImport(named)) nsKind.set(named.name.text, 'ui');
          else if (named) for (const s of named.elements) { if (!s.isTypeOnly) bindUi((s.propertyName ?? s.name).text, s.name.text, s); }
        } else if (mod === '@hello-nexus/sdk') {
          if (named && ts.isNamespaceImport(named)) nsKind.set(named.name.text, 'sdk');
          else if (named) for (const s of named.elements) { if (!s.isTypeOnly) bindSdk((s.propertyName ?? s.name).text, s.name.text, s); }
        } else if (mod === 'react') {
          if (clause.name) nsKind.set(clause.name.text, 'react');
          if (named && ts.isNamespaceImport(named)) nsKind.set(named.name.text, 'react');
          else if (named) {
            for (const s of named.elements) {
              if (s.isTypeOnly) continue;
              const imported = (s.propertyName ?? s.name).text;
              if (imported === 'createElement') createElementLocal.add(s.name.text);
              if (!SCHEMA.REACT_EXPORTS.includes(imported) && imported !== 'default') {
                const c = closest(imported, SCHEMA.REACT_EXPORTS);
                err('react-export-unavailable', `\`react\` has no export ${q(imported)} in an app (the host exposes a fixed set)`, c ? `did you mean ${q(c)}? Available: ${oneOf(SCHEMA.REACT_EXPORTS, 30)}` : `available: ${oneOf(SCHEMA.REACT_EXPORTS, 30)}`, s);
              }
            }
          }
        }
      } else if (pathB && (ts.isExportDeclaration(node) || ts.isExportAssignment(node))) {
        err('no-exports', 'a hand-written module must not use `export`: nothing reads its exports', 'delete the `export` keyword and call `mount(App)`', node);
      } else if (ts.isVariableDeclaration(node)) {
        const init = node.initializer;
        if (ts.isIdentifier(node.name)) {
          declared.add(node.name.text);
          if (init) {
            const k = kindOf(init);
            if (k) nsKind.set(node.name.text, k);
            if (ts.isCallExpression(init)) {
              const h = hookOf(init.expression);
              if (h === 'useDispatch') dispatchVars.add(node.name.text);
            }
            if (ts.isPropertyAccessExpression(init) && init.name.text === 'createElement' && kindOf(init.expression) === 'react') createElementLocal.add(node.name.text);
          }
        } else if (ts.isObjectBindingPattern(node.name) && init) {
          const k = kindOf(init);
          for (const el of node.name.elements) {
            if (!ts.isIdentifier(el.name)) continue;
            declared.add(el.name.text);
            const imported = (el.propertyName ?? el.name).text;
            if (k === 'runtime' && RUNTIME_NS[imported]) nsKind.set(el.name.text, RUNTIME_NS[imported]);
            else if (k === 'ui') bindUi(imported, el.name.text, el);
            else if (k === 'sdk') bindSdk(imported, el.name.text, el);
            else if (k === 'react' && imported === 'createElement') createElementLocal.add(el.name.text);
          }
        }
      } else if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) && node.name) declared.add(node.name.text);
      else if (ts.isParameter(node) && ts.isIdentifier(node.name)) declared.add(node.name.text);
      else if (ts.isBindingElement(node) && ts.isIdentifier(node.name)) declared.add(node.name.text);
      else if (ts.isImportSpecifier(node) || ts.isNamespaceImport(node) || ts.isImportClause(node)) { if (node.name) declared.add(node.name.text); }
    });

    function hookOf(callee) {
      if (ts.isParenthesizedExpression(callee)) return hookOf(callee.expression);
      if (ts.isIdentifier(callee)) return sdkLocal.get(callee.text);
      if (ts.isPropertyAccessExpression(callee) && kindOf(callee.expression) === 'sdk') return callee.name.text;
      return undefined;
    }
    function componentOf(tag) {
      if (ts.isIdentifier(tag)) return uiLocal.has(tag.text) ? { name: uiLocal.get(tag.text), local: tag.text } : undefined;
      if (ts.isPropertyAccessExpression(tag) && kindOf(tag.expression) === 'ui') return { name: tag.name.text, local: null };
      return undefined;
    }

    // The branch of `typeof X === 'function'` (or its negations) where X is known to exist.
    const guardOf = (cond0) => {
      const cond = unwrap(cond0);
      if (!ts.isBinaryExpression(cond)) return undefined;
      const k = cond.operatorToken.kind;
      if (k === ts.SyntaxKind.AmpersandAmpersandToken) { const g = guardOf(cond.left) ?? guardOf(cond.right); return g?.whenTrue ? g : undefined; }
      const t = unwrap(cond.left);
      const lit = strLit(cond.right);
      if (!ts.isTypeOfExpression(t) || lit === undefined) return undefined;
      const x = unwrap(t.expression);
      const name = ts.isIdentifier(x) ? x.text : ts.isPropertyAccessExpression(x) ? x.name.text : undefined;
      const eq = k === ts.SyntaxKind.EqualsEqualsEqualsToken || k === ts.SyntaxKind.EqualsEqualsToken;
      const ne = k === ts.SyntaxKind.ExclamationEqualsEqualsToken || k === ts.SyntaxKind.ExclamationEqualsToken;
      if (!name || !(eq || ne) || (lit !== 'function' && lit !== 'undefined')) return undefined;
      return { name, whenTrue: (eq && lit === 'function') || (ne && lit === 'undefined') };
    };
    function isGuarded(node, name) {
      for (let c = node, p = node.parent; p; c = p, p = p.parent) {
        let g, branch;
        if (ts.isConditionalExpression(p)) { g = guardOf(p.condition); branch = c === p.whenTrue ? true : c === p.whenFalse ? false : undefined; }
        else if (ts.isIfStatement(p)) { g = guardOf(p.expression); branch = c === p.thenStatement ? true : c === p.elseStatement ? false : undefined; }
        else if (ts.isBinaryExpression(p) && p.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken && c === p.right) { g = guardOf(p.left); branch = true; }
        if (g && g.name === name && branch === g.whenTrue) return true;
      }
      return false;
    }

    // ---- value checks
    const literalOf = (n0) => {
      const n = unwrap(n0);
      if (!n) return undefined;
      if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) return { t: 'string', v: n.text, node: n };
      if (ts.isNumericLiteral(n)) return { t: 'number', v: Number(n.text), node: n };
      if (ts.isPrefixUnaryExpression(n) && n.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(n.operand)) return { t: 'number', v: -Number(n.operand.text), node: n };
      if (n.kind === ts.SyntaxKind.TrueKeyword) return { t: 'boolean', v: true, node: n };
      if (n.kind === ts.SyntaxKind.FalseKeyword) return { t: 'boolean', v: false, node: n };
      if (n.kind === ts.SyntaxKind.NullKeyword || (ts.isIdentifier(n) && n.text === 'undefined')) return { t: 'null', node: n };
      if (ts.isArrayLiteralExpression(n)) return { t: 'array', node: n };
      if (ts.isObjectLiteralExpression(n)) return { t: 'object', node: n };
      if (ts.isArrowFunction(n) || ts.isFunctionExpression(n)) return { t: 'function', node: n };
      return undefined;
    };
    const accepts = (spec, lit) => {
      switch (spec.kind) {
        case 'enum': return lit.t === 'string' && spec.values.includes(lit.v);
        case 'tone': return lit.t === 'string' && tones.has(lit.v);
        case 'color': return lit.t === 'string' && (tones.has(lit.v) || HEX.test(lit.v));
        case 'string': case 'number': case 'boolean': return lit.t === spec.kind;
        case 'array': case 'tuple': return lit.t === 'array';
        case 'object': return lit.t === 'object';
        case 'function': return lit.t === 'function';
        case 'union': return spec.of.some((o) => accepts(o, lit));
        default: return true;
      }
    };
    const expected = (spec) => {
      switch (spec.kind) {
        case 'enum': return `one of ${spec.values.map((v) => `"${v}"`).join(', ')}`;
        case 'tone': return `a tone token (${oneOf([...tones], 6)})`;
        case 'color': return 'a tone token or a #rgb / #rrggbb color';
        case 'array': case 'tuple': return 'an array';
        case 'object': return 'an object';
        case 'union': return spec.of.map(expected).join(' or ');
        default: return `a ${spec.kind}`;
      }
    };
    const show = (lit) => (lit.t === 'string' ? `"${lit.v}"` : lit.t === 'array' || lit.t === 'object' || lit.t === 'function' ? `a ${lit.t === 'function' ? 'function' : lit.t}` : String(lit.v));

    const checkObject = (spec, objNode, label) => {
      for (const p of objNode.properties) {
        if (!ts.isPropertyAssignment(p) && !ts.isShorthandPropertyAssignment(p)) continue;
        const key = p.name.getText(sf).replace(/^['"]|['"]$/g, '');
        const field = spec.fields.find((x) => x.name === key);
        if (!field) {
          const c = closest(key, spec.fields.map((x) => x.name));
          err('unknown-field', `${label} has no field ${q(key)}`, c ? `did you mean ${q(c)}? Fields: ${spec.fields.map((x) => x.name).join(', ')}` : `fields: ${spec.fields.map((x) => x.name).join(', ')}`, p.name);
        } else if (ts.isPropertyAssignment(p)) checkValue(field, p.initializer, `${label}.${key}`);
      }
    };
    function checkValue(spec, valueNode, label) {
      const lit = literalOf(valueNode);
      if (!lit || lit.t === 'null') return;
      const node = lit.node;
      if (lit.t === 'function' && !['function', 'any', 'node'].includes(spec.kind)) {
        err('function-prop', `${label} cannot take a function: functions cannot cross to the host`, spec.kind === 'enum' ? `pass one of ${spec.values.map(q).join(', ')} instead` : 'pass a plain value (string, number, boolean, array or object)', node);
        return;
      }
      if (spec.iconName && lit.t === 'string') {
        if (!icons.has(lit.v)) {
          const c = closest(lit.v, catalog.icons);
          err('unknown-icon', `${label} "${lit.v}" is not an icon name`, c ? `did you mean ${q(c)}?` : 'pick a name from the `icons` list in catalog.json', node);
        }
        return;
      }
      if (!accepts(spec, lit)) {
        if (spec.kind === 'enum' && lit.t === 'string') {
          const c = closest(lit.v, spec.values);
          err('bad-enum', `${label} "${lit.v}" is not valid. Allowed: ${spec.values.join(', ')}`, c ? `did you mean ${q(c)}?` : `use one of ${spec.values.map(q).join(', ')}`, node);
        } else if ((spec.kind === 'color' || spec.kind === 'tone' || (spec.kind === 'union' && spec.of.some((o) => o.kind === 'color'))) && lit.t === 'string') {
          const norm = lit.v.toLowerCase().replace(/[_\s]+/g, '-');
          const c = [...tones].find((t) => t.toLowerCase() === norm);
          const hex = NAMED_COLORS[norm];
          err('bad-color', `${label} "${lit.v}" is not a tone token or hex color`, c ? `did you mean ${q(c)}?` : hex ? `named colors do nothing; use ${q(hex)}, or a token (${oneOf([...tones], 8)})` : `use a token (${oneOf([...tones], 8)}) or a #rrggbb hex color; named colors and rgb() do nothing`, node);
        } else {
          let fix;
          if (spec.kind === 'number' && lit.t === 'string' && /^-?\d+(\.\d+)?$/.test(lit.v)) fix = `write it as a number: {${lit.v}}`;
          else if (spec.kind === 'boolean' && lit.t === 'string' && /^(true|false)$/.test(lit.v)) fix = `write it as a boolean: {${lit.v}}`;
          else if (spec.kind === 'string' && lit.t === 'number') fix = `write it as a string: "${lit.v}"`;
          else if (spec.kind === 'boolean' && lit.t === 'number') fix = 'use `true` or `false`';
          err('bad-type', `${label} expects ${expected(spec)}, got ${show(lit)}`, fix ?? `pass ${expected(spec)}`, node);
        }
        return;
      }
      // limits and nested shapes
      if (spec.limits && lit.t === 'number') {
        const { min, max } = spec.limits;
        if ((min !== undefined && lit.v < min) || (max !== undefined && lit.v > max)) {
          warn('limit-exceeded', `${label} ${lit.v} is outside the documented limit ${min ?? ''} to ${max ?? ''}; the host clamps it`, `use a value between ${min ?? '-inf'} and ${max ?? 'inf'}`, node);
        }
      }
      if (spec.limits?.maxLength !== undefined && lit.t === 'string' && lit.v.length > spec.limits.maxLength) {
        warn('limit-exceeded', `${label} is ${lit.v.length} characters; the host keeps ${spec.limits.maxLength}`, `shorten it to ${spec.limits.maxLength} characters or fewer`, node);
      }
      if (lit.t === 'array' && spec.kind === 'array') {
        const els = lit.node.elements;
        if (spec.limits?.maxItems !== undefined && els.length > spec.limits.maxItems) {
          warn('limit-exceeded', `${label} has ${els.length} entries; the host keeps the first ${spec.limits.maxItems}`, `pass at most ${spec.limits.maxItems} entries`, node);
        }
        if (spec.item) for (const el of els) if (!ts.isSpreadElement(el)) checkValue(spec.item, el, `${label} entry`);
      } else if (lit.t === 'object' && spec.kind === 'object' && spec.fields) checkObject(spec, lit.node, label);
      else if (lit.t === 'object' && spec.kind === 'union') {
        const o = spec.of.find((x) => x.kind === 'object' && x.fields);
        if (o) checkObject(o, lit.node, label);
      }
    }

    // ---- elements
    const checkElement = ({ comp, local, attrs, hasChildren, spread, node, tagNode }) => {
      if (local && flagged.has(local)) return;
      if (typeNames.has(comp) && !comps.has(comp)) return;
      const spec = comps.get(comp);
      if (!spec) {
        const c = closest(comp, compNames);
        err('unknown-component', `unknown component ${q(comp)}`, c ? `did you mean ${q(c)}?` : `there is no such component; see catalog.json (${oneOf(compNames, 10)})`, tagNode);
        return;
      }
      needVersion(spec.since, `component ${comp}`, loc(tagNode));
      const propSpecs = new Map(spec.props.map((p) => [p.name, p]));
      const eventNames = new Set(spec.events.map((e) => e.prop));
      const valid = [...propSpecs.keys(), ...eventNames, ...(spec.takesChildren ? ['children'] : [])];
      for (const a of attrs) {
        const name = a.name;
        if (name === 'key' || name === 'ref') continue;
        if (name === 'children') { if (!spec.takesChildren) err('no-children', `${comp} does not take children`, 'remove the children', a.nameNode); continue; }
        const ev = spec.events.find((e) => e.prop === name);
        if (ev) { needVersion(ev.since, `${comp}.${name}`, loc(a.nameNode)); continue; }
        const ps = propSpecs.get(name);
        if (!ps) {
          const alias = PROP_ALIASES[name];
          const lit = a.valueNode ? literalOf(a.valueNode) : undefined;
          let fix;
          if (NO_STYLE.includes(name)) fix = NO_STYLE_FIX;
          else if (alias && valid.includes(alias)) fix = `use ${q(alias)}`;
          else if (/^on[A-Z]/.test(name)) {
            fix = eventNames.size ? `${comp} events: ${[...eventNames].join(', ')}` : `${comp} has no events; put the handler on a pressable component: ${catalog.components.filter((x) => x.events.some((e) => e.prop === 'onPress')).map((x) => x.name).join(', ')}`;
          } else {
            const c = closest(name, valid);
            fix = c ? `did you mean ${q(c)}?` : `valid props: ${valid.join(', ')}`;
          }
          const why = lit?.t === 'function' ? ' (and a function could not cross to the host)' : '';
          err('unknown-prop', `${comp} has no prop ${q(name)}${why}`, fix, a.nameNode);
          continue;
        }
        needVersion(ps.since, `${comp}.${name}`, loc(a.nameNode));
        if (a.valueNode) checkValue(ps, a.valueNode, `${comp} ${name}`);
      }
      if (!spread) {
        for (const p of spec.props) if (p.required && !attrs.some((a) => a.name === p.name)) err('missing-prop', `${comp} needs the ${q(p.name)} prop`, `add ${p.name}=...`, tagNode);
      }
      if (hasChildren && !spec.takesChildren) warn('no-children', `${comp} does not take children; they are ignored`, 'remove the children, or put them in a Stack beside it', tagNode);
      if (comp === 'MediaImport') {
        const up = attrs.find((a) => a.name === 'uploadPath');
        const lit = up?.valueNode ? literalOf(up.valueNode) : undefined;
        if (arr('mediaImport').length === 0) err('missing-capability', 'MediaImport needs `capabilities.mediaImport`', `add \`"mediaImport": ["${lit?.t === 'string' ? lit.v : '/your/upload/route'}"]\` to manifest capabilities`, tagNode);
        else if (lit?.t === 'string' && !arr('mediaImport').includes(lit.v)) err('missing-grant', `uploadPath "${lit.v}" is not in capabilities.mediaImport`, `add ${q(`"${lit.v}"`)} to \`mediaImport\``, up.nameNode);
      }
    };

    // `<X grow />` has no initializer: a stand-in node reads as the literal true.
    const attrsOfJsx = (attributes) => {
      const out = [];
      let spread = false;
      for (const a of attributes.properties) {
        if (ts.isJsxSpreadAttribute(a)) { spread = true; continue; }
        const name = a.name.getText(sf);
        const init = a.initializer;
        const valueNode = !init ? { kind: ts.SyntaxKind.TrueKeyword, getStart: () => a.getStart(sf) } : ts.isStringLiteral(init) ? init : ts.isJsxExpression(init) ? init.expression : undefined;
        out.push({ name, nameNode: a.name, valueNode });
      }
      return { attrs: out, spread };
    };

    const handleJsx = (node, opening) => {
      const tag = opening.tagName;
      if (ts.isIdentifier(tag) && /^[a-z]/.test(tag.text)) {
        const sdkName = DOM_TO_SDK[tag.text];
        err('raw-dom', `<${tag.text}> is a raw DOM element; there is no DOM in an app`, sdkName ? `use ${q(sdkName)}` : 'compose components from `@hello-nexus/sdk/ui`', tag);
        return;
      }
      const c = componentOf(tag);
      if (!c) return;
      const { attrs, spread } = attrsOfJsx(opening.attributes);
      const hasChildren = ts.isJsxElement(node) && node.children.some((ch) => !(ts.isJsxText(ch) && ch.containsOnlyTriviaWhiteSpaces));
      checkElement({ comp: c.name, local: c.local, attrs, hasChildren, spread, node, tagNode: tag });
    };

    const handleCreateElement = (call) => {
      const [first, second, ...children] = call.arguments;
      if (!first) return;
      if (ts.isStringLiteral(first) && /^[a-z]/.test(first.text)) {
        const sdkName = DOM_TO_SDK[first.text];
        err('raw-dom', `'${first.text}' is a raw DOM element; there is no DOM in an app`, sdkName ? `use ${q(sdkName)}` : 'compose components from `UI`', first);
        return;
      }
      const c = componentOf(first);
      if (!c) return;
      const attrs = [];
      let spread = false;
      const props = second && ts.isObjectLiteralExpression(second) ? second : null;
      if (second && !props && !(second.kind === ts.SyntaxKind.NullKeyword)) spread = true;
      for (const p of props?.properties ?? []) {
        if (ts.isSpreadAssignment(p)) { spread = true; continue; }
        if (ts.isPropertyAssignment(p)) attrs.push({ name: p.name.getText(sf).replace(/^['"]|['"]$/g, ''), nameNode: p.name, valueNode: p.initializer });
        else if (ts.isShorthandPropertyAssignment(p)) attrs.push({ name: p.name.text, nameNode: p.name, valueNode: undefined });
      }
      checkElement({ comp: c.name, local: c.local, attrs, hasChildren: children.length > 0, spread, node: call, tagNode: first });
    };

    // ---- calls: hooks, grants, mount, forbidden patterns
    const strLit = (n) => {
      const u = n && unwrap(n);
      return u && (ts.isStringLiteral(u) || ts.isNoSubstitutionTemplateLiteral(u)) ? u.text : undefined;
    };
    const staticUrl = (n) => {
      const u = unwrap(n);
      if (!u) return undefined;
      let text;
      if (ts.isStringLiteral(u) || ts.isNoSubstitutionTemplateLiteral(u)) text = u.text;
      else if (ts.isTemplateExpression(u)) text = u.head.text;
      else return undefined;
      return text;
    };
    const checkAction = (name, nameNode, via) => {
      const a = actions.get(name);
      if (!a) {
        const c = closest(name, [...actions.keys()]);
        err('unknown-action', `unknown host action ${q(name)}`, c ? `did you mean ${q(c)}?` : `known actions: ${oneOf([...actions.keys()], 20)}`, nameNode);
        return undefined;
      }
      if (!arr('dispatch').includes(name)) err('missing-grant', `action ${q(name)} is used but not granted`, `add \`"dispatch": [${[...new Set([...arr('dispatch'), name])].map((x) => `"${x}"`).join(', ')}]\` to manifest capabilities`, nameNode);
      if (via === 'poll' && a.kind === 'write') warn('poll-write', `useHostAction polls, and ${q(name)} is a write action`, 'call write actions once, from an event handler, with `useDispatch()`', nameNode);
      return a;
    };

    const urlHostCheck = (n, hookName) => {
      const text = staticUrl(n);
      if (text === undefined || text === '') { if (arr('net.fetch').length === 0) err('missing-capability', `${hookName} is used but the manifest grants no hosts`, 'add `"net.fetch": ["api.example.com"]` (bare host names) to capabilities', n); return; }
      const m = /^([a-z][a-z0-9+.-]*):\/\/([^/?#:@]+)/i.exec(text);
      if (!m) {
        if (text.length > 0 && !/^https?:\/\/$/i.test(text) && !text.startsWith('http')) err('bad-url', `${hookName} needs an absolute https:// URL, got "${text}"`, 'write the full URL, for example `https://api.example.com/data`', n);
        return;
      }
      if (m[1].toLowerCase() !== 'https') { err('bad-url', `${hookName} only fetches https: URLs, got ${m[1]}:`, 'use an https URL', n); return; }
      const host = m[2].toLowerCase();
      if (SCHEMA.FORBIDDEN_HOST_SUFFIXES.some((s) => host === s || host.endsWith('.' + s))) return; // reported by the cloud-host scan
      if (!arr('net.fetch').some((h) => h.toLowerCase() === host)) {
        err('missing-grant', `host "${host}" is fetched but not in capabilities["net.fetch"]`, `add \`"net.fetch": [${[...new Set([...arr('net.fetch'), host])].map((x) => `"${x}"`).join(', ')}]\` to manifest capabilities`, n);
      }
    };

    // A series literal that uses a newer key or mode needs the version that introduced it (see VALUE_SINCE).
    const valueFloors = (obj) => {
      const props = obj.properties.filter((p) => ts.isPropertyAssignment(p) && p.name);
      const keyOf = (p) => p.name.getText(sf).replace(/^['"]|['"]$/g, '');
      for (const f of catalog.versioning.valueFloors ?? []) {
        if (f.alongside && !props.some((p) => f.alongside.includes(keyOf(p)))) continue;
        const hit = props.find((p) => keyOf(p) === f.key && (f.value === undefined || (literalOf(p.initializer)?.t === 'string' && literalOf(p.initializer).v === f.value)));
        if (hit) needVersion(f.since, f.name, loc(hit.name));
      }
    };
    walk(ts, sf, (node) => {
      if (ts.isObjectLiteralExpression(node)) valueFloors(node);
      if (ts.isJsxSelfClosingElement(node)) handleJsx(node, node);
      else if (ts.isJsxElement(node)) handleJsx(node, node.openingElement);
      else if (ts.isCallExpression(node)) {
        let callee = node.expression;
        while (ts.isParenthesizedExpression(callee) || ts.isNonNullExpression(callee)) callee = callee.expression;
        // React.createElement / h
        if ((ts.isIdentifier(callee) && createElementLocal.has(callee.text)) || (ts.isPropertyAccessExpression(callee) && callee.name.text === 'createElement' && kindOf(callee.expression) === 'react')) { handleCreateElement(node); return; }
        // useDispatch()('action')
        const direct = ts.isCallExpression(callee) && hookOf(callee.expression) === 'useDispatch';
        if (direct || (ts.isIdentifier(callee) && dispatchVars.has(callee.text))) {
          const [aN, argsN] = node.arguments;
          const name = strLit(aN);
          if (name) {
            const a = checkAction(name, aN, 'call');
            const keys = a?.argKeys;
            const obj = argsN && unwrap(argsN);
            if (keys && obj && ts.isObjectLiteralExpression(obj)) {
              for (const p of obj.properties) {
                if (!ts.isPropertyAssignment(p) && !ts.isShorthandPropertyAssignment(p)) continue;
                const k = p.name.getText(sf).replace(/^['"]|['"]$/g, '');
                if (!keys.includes(k)) {
                  const c = closest(k, keys);
                  warn('unknown-action-arg', `action ${q(name)} takes ${keys.map(q).join(', ')}, not ${q(k)}`, c ? `rename ${q(k)} to ${q(c)}` : `use ${keys.map(q).join(', ')}`, p.name);
                }
              }
            }
            if (name === 'system.openUrl' && obj && ts.isObjectLiteralExpression(obj)) {
              for (const p of obj.properties) {
                if (ts.isPropertyAssignment(p) && p.name.getText(sf) === 'url') urlHostCheck(p.initializer, 'system.openUrl');
              }
            }
          }
          return;
        }
        const h = hookOf(callee);
        if (!h) {
          if (ts.isIdentifier(callee) && !declared.has(callee.text)) {
            if (SCHEMA.SANDBOX_GLOBALS[callee.text]) err('sandbox-global', `${q(callee.text)} does not exist in the sandbox`, SCHEMA.SANDBOX_GLOBALS[callee.text], callee);
          }
          return;
        }
        const spec = hooks.get(h);
        const calleeName = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : '';
        // A call inside a typeof guard has a fallback, so it does not raise the version floor.
        if (spec && !isGuarded(node, calleeName)) needVersion(spec.since, `hook ${h}`, loc(callee));
        const a0 = node.arguments[0];
        if (h === 'mount') {
          mounted = true;
          const obj = a0 && unwrap(a0);
          if (obj && ts.isObjectLiteralExpression(obj) && obj.properties.some((p) => p.name && p.name.getText(sf) === 'page') && manifest && manifest.page !== true) {
            warn('page-not-enabled', 'mount({ page }) renders a page, but manifest.page is not true, so the tile never opens it', 'add `"page": true` to the manifest', callee);
          }
        } else if (h === 'useSensor' || h === 'useSensors') {
          const lit = strLit(a0);
          const grants = arr('sensors.read');
          if (lit !== undefined) {
            const fam = lit.split('.')[0];
            if (fam && !fam.includes('*') && !catalog.sensors.families.includes(fam.toLowerCase())) {
              const c = closest(fam, catalog.sensors.families);
              warn('unknown-sensor-family', `sensor "${lit}" starts with "${fam}", which is not a sensor family`, c ? `did you mean ${q(c + lit.slice(fam.length))}?` : `families: ${catalog.sensors.families.join(', ')}. Fans are readings under motherboard.* and gpu.*`, a0);
            }
            if (!grants.some((g) => globMatch(g, lit))) {
              err('missing-grant', `sensor "${lit}" is read but not covered by capabilities["sensors.read"]`, `add \`"sensors.read": [${[...new Set([...grants, grantFor(lit)])].map((x) => `"${x}"`).join(', ')}]\` to manifest capabilities`, a0);
            }
          } else if (grants.length === 0) {
            err('missing-capability', `${h} is used but the manifest grants no sensors`, 'add `"sensors.read": ["cpu.*", "gpu.*"]` (globs of the sensors to read) to manifest capabilities', callee);
          }
        } else if (h === 'useFetch' || h === 'request') {
          if (a0 && !(unwrap(a0).kind === ts.SyntaxKind.NullKeyword)) urlHostCheck(a0, h);
        } else if (h === 'useHostAction' || h === 'useTopic') {
          const name = strLit(a0);
          if (name !== undefined) {
            if (h === 'useTopic' && !topics.has(name)) {
              const c = closest(name, [...topics.keys()]);
              err('unknown-topic', `${q(name)} is not a topic`, c ? `did you mean ${q(c)}? Topics: ${[...topics.keys()].join(', ')}` : `topics: ${[...topics.keys()].join(', ')}. Any other read uses \`useHostAction\``, a0);
            } else checkAction(name, a0, h === 'useTopic' ? 'topic' : 'poll');
          } else if (arr('dispatch').length === 0) err('missing-capability', `${h} is used but the manifest grants no actions`, 'add `"dispatch": ["media.nowPlaying"]` (the action names to call) to manifest capabilities', callee);
        } else if (h === 'useDispatch') {
          if (arr('dispatch').length === 0) err('missing-capability', 'useDispatch is used but the manifest grants no actions', 'add `"dispatch": ["displays.setBrightness"]` (the action names to call) to manifest capabilities', callee);
        } else if (h === 'useAppData') {
          if (caps.appData !== true) err('missing-capability', 'useAppData is used but the manifest does not grant it', 'add `"appData": true` to manifest capabilities', callee);
        } else if (h === 'useAudio') {
          if (caps.audio !== true) err('missing-capability', 'useAudio is used but the manifest does not grant it', 'add `"audio": true` to manifest capabilities', callee);
        } else if (h === 'track') {
          if (caps.telemetry !== true) err('missing-capability', 'track is used but the manifest does not grant it', 'add `"telemetry": true` to manifest capabilities', callee);
        }
      }
    });

    // settings read by name
    walk(ts, sf, (node) => {
      if (!ts.isVariableDeclaration(node) || !ts.isObjectBindingPattern(node.name) || !node.initializer || !ts.isCallExpression(node.initializer)) return;
      if (hookOf(node.initializer.expression) !== 'useSettings') return;
      for (const el of node.name.elements) {
        if (el.dotDotDotToken) continue;
        const key = (el.propertyName ?? el.name).getText(sf);
        if (settingKeys && !settingKeys.includes(key)) {
          const c = closest(key, settingKeys);
          warn('unknown-setting', `useSettings reads ${q(key)}, which manifest.settings does not define`, c ? `did you mean ${q(c)}?` : `add \`{ "key": "${key}", "type": "string", "label": "...", "default": "" }\` to manifest settings`, el);
        }
      }
    });

    // sandbox globals used as values, and cloud hosts handed to a fetch or openUrl
    walk(ts, sf, (node) => {
      if (!ts.isIdentifier(node) || !SCHEMA.SANDBOX_GLOBALS[node.text] || declared.has(node.text)) return;
      const p = node.parent;
      if (ts.isCallExpression(p) && p.expression === node) return; // reported with the call
      if ((ts.isPropertyAccessExpression(p) && p.name === node) || (ts.isPropertyAssignment(p) && p.name === node) || ts.isTypeReferenceNode(p) || ts.isImportSpecifier(p) || ts.isJsxAttribute(p)) return;
      if (ts.isNewExpression(p) || ts.isPropertyAccessExpression(p) || ts.isElementAccessExpression(p)) err('sandbox-global', `${q(node.text)} does not exist in the sandbox`, SCHEMA.SANDBOX_GLOBALS[node.text], node);
    });
    walk(ts, sf, (node) => {
      if (!ts.isStringLiteral(node) && !ts.isNoSubstitutionTemplateLiteral(node) && !ts.isTemplateHead(node)) return;
      const m = cloudHost(node.text);
      if (!m) return;
      // A link a user can follow is fine; a fetch or an openUrl is a call.
      let p = node.parent;
      while (p && (ts.isTemplateExpression(p) || ts.isParenthesizedExpression(p) || ts.isAsExpression(p))) p = p.parent;
      const callLike = p && ((ts.isCallExpression(p) && (() => { const h = hookOf(p.expression); return h === 'useFetch' || h === 'request'; })()) || (ts.isPropertyAssignment(p) && p.name.getText(sf) === 'url' && isOpenUrlArgs(p.parent)));
      if (callLike) (cloudSev === 'error' ? err : warn)('cloud-host', cloudMessage(`"${m}"`, cloudSev), CLOUD_FIX, node);
    });
    function isOpenUrlArgs(obj) {
      const call = obj.parent;
      return ts.isCallExpression(call) && call.arguments[0] && ts.isStringLiteral(call.arguments[0]) && call.arguments[0].text === 'system.openUrl';
    }
  }

  for (const file of renderer) {
    const { sf, rel } = file;
    walk(ts, sf, (node) => {
      if (!ts.isStringLiteral(node) && !ts.isNoSubstitutionTemplateLiteral(node) && !ts.isTemplateHead(node)) return;
      const m = cloudHost(node.text);
      if (!m) return;
      const { line, character } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
      r.add(cloudSev, 'cloud-host', cloudMessage(`"${m}"`, cloudSev), CLOUD_FIX, { file: rel, line: line + 1, column: character + 1 });
    });
  }

  if (files.length && !mounted) {
    r.error('no-mount', 'mount() is never called, so the tile renders nothing and logs nothing', pathB ? 'add `SDK.mount(App)` (with `const { mount } = SDK`) at the top level' : 'add `mount(App)` at the top level of index.tsx, with `import { mount } from \'@hello-nexus/sdk\'`', files[0] ? { file: files[0].rel } : {});
  }

  // version floor
  if (manifest && uses.length) {
    const need = uses.reduce((a, u) => (cmpVersion(parseVersion(u.since), parseVersion(a.since)) > 0 ? u : a), uses[0]);
    const have = parseVersion(manifest.min_nexus_version);
    const whats = [...new Set(uses.filter((u) => u.since === need.since).map((u) => u.what))];
    const list = oneOf(whats, 4);
    if (manifest.min_nexus_version == null) r.error('missing-min-version', `manifest.min_nexus_version is missing, but the app uses features newer than Nexus ${catalog.versioning.baselineNexusVersion} (${list})`, `add \`"min_nexus_version": "${need.since}"\``, { file: 'manifest.json' });
    else if (have && cmpVersion(have, parseVersion(need.since)) < 0) r.error('min-version-too-low', `manifest.min_nexus_version ${manifest.min_nexus_version} is older than the features used need (${list} first ship in ${need.since})`, `set \`"min_nexus_version": "${need.since}"\``, { file: 'manifest.json' });
  }
}

function cloudHost(text) {
  const m = /(?:^|[^a-z0-9.-])((?:[a-z0-9-]+\.)*(?:hellonexus\.com))(?![a-z0-9-])/i.exec(text);
  return m && SCHEMA.FORBIDDEN_HOST_SUFFIXES.some((s) => m[1].toLowerCase() === s || m[1].toLowerCase().endsWith('.' + s)) ? m[1] : null;
}

// ---- entry points -----------------------------------------------------------------------

/** Validates the app folder. Returns the sorted diagnostics; throws only when the folder is unreadable. */
export function validateApp(appDir, { catalog = loadCatalog(), typescriptBases } = {}) {
  const dir = resolve(appDir);
  if (!existsSync(dir)) throw Object.assign(new Error(`${dir} does not exist`), { exitCode: 2 });
  const r = new Report();
  let manifest;
  try { manifest = checkManifest(dir, catalog, r); } catch (e) {
    throw Object.assign(new Error(`internal error while checking the manifest: ${e.message}`), { exitCode: 3 });
  }
  const { ts, unsupported } = loadTypeScript(dir, typescriptBases);
  let sourceChecked = false;
  const hasSource = existsSync(join(dir, 'index.tsx')) || existsSync(join(dir, 'widget.mjs'));
  if (!hasSource) r.error('missing-entry', 'missing index.tsx (or widget.mjs for a hand-written app)', 'create index.tsx and call `mount(App)`, or copy a recipe', {});
  else if (!ts) {
    r.warn('source-skipped', unsupported ? `source checks were skipped: the installed typescript ${unsupported} is unsupported (needs ${TS_RANGE})` : 'source checks were skipped: the `typescript` package could not be found',
      unsupported ? 'run `npm install --save-dev typescript@6` in the app folder, then validate again' : 'run `npm install --save-dev typescript` in the app folder (or next to the CLI), then validate again', {});
  }
  else {
    const src = collectSources(dir, ts, r);
    try { analyze({ ts, catalog, manifest, r, files: src.files, pathB: src.pathB, renderer: src.renderer }); } catch (e) {
      throw Object.assign(new Error(`internal error while checking the source: ${e.message}`), { exitCode: 3 });
    }
    sourceChecked = true;
  }
  const order = (d) => [d.file === 'manifest.json' || !d.file ? 0 : 1, d.file ?? '', d.line ?? 0, d.column ?? 0];
  const diagnostics = r.items.map((d, i) => ({ d, i })).sort((a, b) => {
    const x = order(a.d), y = order(b.d);
    for (let k = 0; k < x.length; k++) if (x[k] !== y[k]) return x[k] < y[k] ? -1 : 1;
    return a.i - b.i;
  }).map((e) => e.d);
  return { diagnostics, sourceChecked };
}

const where = (d) => (d.file ? ` (${d.file}${d.line ? `:${d.line}:${d.column}` : ''})` : '');

/** The diagnostics as the plain-text lines `nexus-app validate` prints. */
export function formatText(diagnostics) {
  const out = [];
  for (const d of diagnostics) {
    out.push(`${d.severity === 'error' ? 'error' : 'warn'}: ${d.message}${d.file && d.file !== 'manifest.json' ? where(d) : ''} [${d.code}]`);
    if (d.fix) out.push(`  fix: ${d.fix}`);
  }
  return out;
}

/** The JSON document `--json` prints on stdout. */
export function toJson(dir, { diagnostics, sourceChecked }) {
  const errors = diagnostics.filter((d) => d.severity === 'error').length;
  return { ok: errors === 0, dir, errors, warnings: diagnostics.length - errors, sourceChecked, diagnostics };
}
