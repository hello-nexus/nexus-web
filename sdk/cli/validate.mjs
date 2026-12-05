// `nexus-app validate`: checks the manifest and, with the TypeScript compiler API, the source against catalog.json; static literals only.

import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, dirname, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as SCHEMA from './schema.mjs';
import { closest, q, oneOf, PROP_ALIASES, NO_STYLE, NO_STYLE_FIX, DOM_TO_SDK, checkSpec } from './contractText.mjs';
import { analyze, parseVersion, cmpVersion, globMatch, cloudSeverity, cloudMessage, CLOUD_FIX, Report, grantFor, walk, cloudHost } from './analyze.mjs';

export { closest, PROP_ALIASES, globMatch };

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
