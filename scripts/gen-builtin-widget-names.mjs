#!/usr/bin/env node
/**
 * The display names of the built-in widgets per locale. A Wingman widget may not take an English one or one in the
 * user's current UI language (other locales' names stay free, so "Actions" is not blocked for an English user). The service
 * embeds the result (data/builtin-widget-names.json) so the check never depends on a dashboard being open.
 *
 *   node scripts/gen-builtin-widget-names.mjs                      write sdk/docs/wingman/builtin-widget-names.json and src/lib/builtinWidgetNames.json (the client's own check)
 *   node scripts/gen-builtin-widget-names.mjs --service <checkout>  also write <checkout>/data/builtin-widget-names.json
 *   node scripts/gen-builtin-widget-names.mjs --check [--service <checkout>]   exit 1 when a copy is stale
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = join(ROOT, 'sdk', 'docs', 'wingman', 'builtin-widget-names.json');
const CLIENT_COPY = join(ROOT, 'src', 'lib', 'builtinWidgetNames.json');

/** The i18n keys the built-in app manifests name themselves with. */
export function builtinNameKeys(root = ROOT) {
  const widgets = join(root, 'src', 'panel', 'widgets');
  const keys = new Set();
  for (const dir of readdirSync(widgets, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    for (const file of ['index.ts', 'index.tsx']) {
      const path = join(widgets, dir.name, file);
      if (!existsSync(path)) continue;
      for (const m of readFileSync(path, 'utf8').matchAll(/i18nKey:\s*'([^']+)'/g)) keys.add(m[1]);
    }
  }
  return [...keys].sort();
}

/** The names the keys have in each locale, keyed by locale code (the locale file name), each list distinct and sorted. */
export function builtinNames(root = ROOT) {
  const keys = builtinNameKeys(root);
  const locales = join(root, 'src', 'locales');
  const out = {};
  for (const file of readdirSync(locales).filter(f => f.endsWith('.json')).sort()) {
    const strings = JSON.parse(readFileSync(join(locales, file), 'utf8'));
    const names = new Set();
    for (const key of keys) {
      const value = strings[key];
      if (typeof value === 'string' && value.trim() && value !== key) names.add(value.trim());
    }
    out[file.slice(0, -'.json'.length)] = [...names].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
  }
  return out;
}

export const builtinNamesJson = (root = ROOT) => JSON.stringify({ locales: builtinNames(root) }, null, 2) + '\n';

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const check = args.includes('--check');
  const service = args.includes('--service') ? args[args.indexOf('--service') + 1] : null;
  const text = builtinNamesJson();
  const targets = [OUT, CLIENT_COPY, ...(service ? [join(service, 'data', 'builtin-widget-names.json')] : [])];
  let stale = false;
  for (const target of targets) {
    const current = existsSync(target) ? readFileSync(target, 'utf8') : null;
    if (check) {
      if (current !== text) { console.error(`${target} is stale`); stale = true; }
    } else if (current !== text) {
      writeFileSync(target, text);
      console.log(`wrote ${target}`);
    }
  }
  process.exit(stale ? 1 : 0);
}
