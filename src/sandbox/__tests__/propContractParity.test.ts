// @vitest-environment node
// The runtime prop check (src/sandbox/propContract.ts) and `nexus-app validate` read one catalog and
// must say the same thing about the same prop: each case below is run through both and compared by
// code, message and fix. A top-level required prop that is absent is left out: at runtime `undefined`
// is a value still loading, so only the static check can call it missing. A case the two disagree on is drift.

import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-expect-error plain ESM with no type declarations
import * as cli from '../../../sdk/cli/validate.mjs';
import { checkElement, indexCatalog, type Catalog } from '../propContract';

const catalog = JSON.parse(readFileSync(join(__dirname, '../../../sdk/docs/catalog.json'), 'utf8')) as Catalog;
const ix = indexCatalog(catalog);

/** `src` is the props object as source for the CLI when JSON cannot say it (a function, a spread); `props` is what the host receives. */
interface Case { name: string; comp: string; props: Record<string, unknown>; src?: string }

const CASES: Case[] = [
  { name: 'Tabs entry uses value for key (T1 failure)', comp: 'Tabs', props: { tabs: [{ value: 'cpu', label: 'CPU' }], value: 'cpu' } },
  { name: 'Tabs entry uses id and value', comp: 'Tabs', props: { tabs: [{ id: 'a', value: 'a', label: 'A' }] } },
  { name: 'Tabs entry is a string', comp: 'Tabs', props: { tabs: ['CPU', 'GPU'] } },
  { name: 'Tabs well formed', comp: 'Tabs', props: { tabs: [{ key: 'a', label: 'A' }], value: 'a' } },
  { name: 'Text typo', comp: 'Text', props: { value: 'x', sizee: 14 } },
  { name: 'Text reflex names', comp: 'Text', props: { value: 'x', color: 'red', fontSize: 12 } },
  { name: 'Text bad enum', comp: 'Text', props: { value: 'x', weight: 'heavy' } },
  { name: 'Text bad color name', comp: 'Text', props: { value: 'x', tone: 'red' } },
  { name: 'Text bad hex', comp: 'Text', props: { value: 'x', tone: '#12' } },
  { name: 'Text number as string', comp: 'Text', props: { value: 'x', size: 14, opacity: '0.5' } },
  { name: 'Stack style prop', comp: 'Stack', props: { style: 'gap:4px', className: 'a' } },
  { name: 'Stack boolean as string', comp: 'Stack', props: { grow: 'true' } },
  { name: 'Stack bad direction', comp: 'Stack', props: { direction: 'vertical' } },
  { name: 'Icon unknown name', comp: 'Icon', props: { name: 'thermometerr' } },
  { name: 'Button onClick', comp: 'Button', props: { label: 'Go', onClick: 1 } },
  { name: 'Chart series guessed fields', comp: 'Chart', props: { series: [{ id: 'cpu', label: 'CPU', points: [1, 2] }] } },
  { name: 'Chart series well formed', comp: 'Chart', props: { series: [{ values: [1, 2, 3], tone: 'accent' }] } },
  { name: 'Gauge string value', comp: 'Gauge', props: { value: '5' } },
  { name: 'function for a closed value', comp: 'Stack', props: { direction: () => 1 }, src: '{ direction: () => 1 }' },
  { name: 'long value is clipped', comp: 'Text', props: { weight: 'x'.repeat(100) } },
  { name: 'literal entry with a near-miss field', comp: 'Tabs', props: { tabs: [{ key: 'a', labl: 'A' }], value: 'a' } },
  { name: 'extra field on a complete entry', comp: 'Tabs', props: { tabs: [{ key: 'a', label: 'A', extra: 1 }], value: 'a' } },
  { name: 'computed entry with extra data', comp: 'Tabs', props: { tabs: [{ key: 'a', label: 'A', id: 1, name: 'n', raw: {} }], value: 'a' }, src: "{ tabs: [{ ...d, key: 'a', label: 'A', id: 1, name: 'n', raw: {} }], value: 'a' }" },
  { name: 'entry of unrelated fields', comp: 'Tabs', props: { tabs: [{ id: 1, name: 'n' }], value: 'a' } },
];

const toLiteral = (c: Case): string => c.src ?? JSON.stringify(c.props);
const flat = (d: { code: string; message: string; fix?: string }) => `${d.code}|${d.message}|${d.fix ?? ''}`;

function viaCli(c: Case): string[] {
  const dir = mkdtempSync(join(tmpdir(), 'nexus-parity-'));
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ schema: 'nexus.app/1', id: 'local.wingman.parity', name: 'P', version: '0.1.0', runtime: 'sdk', min_nexus_version: '3.1.13-0' }));
  writeFileSync(join(dir, 'widget.mjs'), `const { React, UI, SDK } = globalThis.__nexusRuntime;\nconst { mount } = SDK;\nconst h = React.createElement;\nconst d = {};\nfunction App() { return h(UI.${c.comp}, ${toLiteral(c)}); }\nmount(App);\n`);
  const out = cli.validateApp(dir) as { diagnostics: { file?: string; code: string; message: string; fix?: string; severity: string }[] };
  return out.diagnostics.filter((d) => d.file === 'widget.mjs' && d.severity === 'error' && d.code !== 'missing-prop').map(flat).sort();
}

function viaRuntime(c: Case): string[] {
  const spec = catalog.components.find((x) => x.name === c.comp)!;
  const known = new Set([...spec.props.map((p) => p.name), ...spec.events.map((e) => e.prop)]);
  const properties: Record<string, unknown> = {};
  const attributes: Record<string, string> = {};
  for (const [k, v] of Object.entries(c.props)) {
    if (spec.props.some((p) => p.name === k)) properties[k] = v;
    else if (!known.has(k)) attributes[k] = String(v);
  }
  return checkElement(ix, { element: spec.element, properties, attributes }).map(flat).sort();
}

describe('runtime prop check parity with nexus-app validate', () => {
  for (const c of CASES) {
    it(c.name, () => {
      expect(viaRuntime(c)).toEqual(viaCli(c));
    });
  }
});
