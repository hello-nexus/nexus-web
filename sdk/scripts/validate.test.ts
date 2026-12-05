// @vitest-environment node
// `nexus-app validate` and the catalog it reads: a clean fixture app passes with nothing to say,
// and every error class has a fixture that fails with a code and a concrete fix.

import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
// @ts-expect-error plain ESM with no type declarations
import * as v from '../cli/validate.mjs';
// @ts-expect-error plain ESM with no type declarations
import * as schema from '../cli/schema.mjs';
// @ts-expect-error plain ESM with no type declarations
import * as gen from './gen-reference.mjs';

const SDK = join(dirname(fileURLToPath(import.meta.url)), '..');
const CLI = join(SDK, 'cli', 'nexus-app.mjs');
const read = (p: string) => readFileSync(p, 'utf8');

interface Diag { severity: string; code: string; message: string; fix?: string; file?: string; line?: number }
type Manifest = Record<string, unknown> & { capabilities?: Record<string, unknown>; settings?: Record<string, unknown>[] };

const CLEAN_MANIFEST = (): Manifest => ({
  schema: 'nexus.app/1', id: 'com.example.fixture', name: 'Fixture', version: '0.1.0', runtime: 'sdk',
  min_nexus_version: schema.SINCE.Stat, page: false, sizes: ['2x2', '4x2'], default_size: '2x2',
  capabilities: {
    'sensors.read': ['cpu.*'], 'net.fetch': ['api.example.com'], dispatch: ['displays.list', 'displays.setBrightness'], config: true, code: 'worker',
  },
  settings: [{ key: 'sensor', type: 'sensor', label: 'Sensor', default: 'cpu.*.temperature.*' }],
});

const CLEAN_SOURCE = `import { useState } from 'react';
import { mount, useSensors, useFetch, useDispatch, useHostAction, useSettings } from '@hello-nexus/sdk';
import { Stack, Text, Gauge, Button, Select, Slider, Icon, Stat } from '@hello-nexus/sdk/ui';

function App() {
  const { sensor } = useSettings<{ sensor: string }>();
  const temps = useSensors('cpu.*.temperature.*');
  const weather = useFetch<{ t: number }>('https://api.example.com/now');
  const list = useHostAction('displays.list', { refreshMs: 5000 });
  const dispatch = useDispatch();
  const [mode, setMode] = useState('a');
  return (
    <Stack direction="column" gap={8} padding={12} grow>
      <Text value="Hello" tone="accent" size={14} weight="bold" />
      <Gauge value={temps.length + (weather.data?.t ?? 0)} min={0} max={100} label="x" />
      <Select value={mode} options={[{ value: 'a', label: 'A', icon: 'home' }]} onChange={setMode} />
      <Slider value={list.loading ? 0 : 5} min={0} max={10} format="percent" unit="ms" onChange={(n) => dispatch('displays.setBrightness', { id: 'd', value: Math.round(n) })} />
      <Button label="Go" icon="play" onPress={() => undefined} />
      <Icon name="cpu" />
      <Stat label="Sensor" value={sensor} />
    </Stack>
  );
}

mount(App);
`;

function makeApp(manifest: Manifest | null, source: string | null, file = 'index.tsx'): string {
  const dir = mkdtempSync(join(tmpdir(), 'nexus-validate-'));
  if (manifest) writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest));
  if (source !== null) writeFileSync(join(dir, file), source);
  return dir;
}
const run = (dir: string): Diag[] => v.validateApp(dir).diagnostics;
const codes = (d: Diag[]) => d.map((x) => x.code);
const find = (d: Diag[], code: string) => d.find((x) => x.code === code);

/** A clean app with `edit` applied to the source (a [from, to] list) and/or the manifest. */
function mutate(edits: [string, string][], manifest?: (m: Manifest) => void): Diag[] {
  let src = CLEAN_SOURCE;
  for (const [from, to] of edits) {
    expect(src, `fixture is missing ${from}`).toContain(from);
    src = src.replace(from, to);
  }
  const m = CLEAN_MANIFEST();
  manifest?.(m);
  return run(makeApp(m, src));
}

describe('clean fixture', () => {
  it('has nothing to report', () => {
    expect(run(makeApp(CLEAN_MANIFEST(), CLEAN_SOURCE))).toEqual([]);
  });

  it('really analyzed the source (the other fixtures would otherwise pass for the wrong reason)', () => {
    const r = v.validateApp(makeApp(CLEAN_MANIFEST(), CLEAN_SOURCE));
    expect(r.sourceChecked).toBe(true);
  });
});

describe('source errors, each with a suggested fix', () => {
  const cases: { name: string; edits: [string, string][]; code: string; severity?: string; fix: string; manifest?: (m: Manifest) => void }[] = [
    { name: 'a misspelled component', edits: [['Gauge', 'Gaug'], ['Gauge', 'Gaug']], code: 'unknown-component', fix: 'Gauge' },
    { name: 'a component imported from the wrong package', edits: [["mount, useSensors", "mount, Stack as S0, useSensors"]], code: 'component-from-sdk', fix: "'@hello-nexus/sdk/ui'" },
    { name: 'an unknown sdk export', edits: [['useFetch, useDispatch', 'useFetchh, useDispatch']], code: 'unknown-export', fix: 'useFetch' },
    { name: 'react-dom', edits: [["import { useState }", "import { render } from 'react-dom';\nimport { useState }"]], code: 'react-dom', fix: 'sdk/ui' },
    { name: 'a react export the host does not expose', edits: [["import { useState }", "import { useFormStatus, useState }"]], code: 'react-export-unavailable', fix: 'available' },
    { name: 'className', edits: [['size={14}', 'size={14} className="x"']], code: 'unknown-prop', fix: 'no style' },
    { name: 'onClick', edits: [['onPress={() => undefined}', 'onClick={() => undefined}']], code: 'unknown-prop', fix: 'onPress' },
    { name: 'a prop typo', edits: [['padding={12}', 'paddin={12}']], code: 'unknown-prop', fix: 'padding' },
    { name: 'a value outside an enum', edits: [['weight="bold"', 'weight="bolder"']], code: 'bad-enum', fix: 'bold' },
    { name: 'a named color', edits: [['tone="accent"', 'tone="red"']], code: 'bad-color', fix: '#ff0000' },
    { name: 'a number written as a string', edits: [['gap={8}', 'gap="8"']], code: 'bad-type', fix: '{8}' },
    { name: 'a function for a closed value', edits: [['format="percent"', 'format={(n: number) => String(n)}']], code: 'function-prop', fix: 'percent' },
    { name: 'an unknown icon', edits: [['icon="play"', 'icon="Play"']], code: 'unknown-icon', fix: 'play' },
    { name: 'an unknown icon inside an options array', edits: [["icon: 'home'", "icon: 'hom'"]], code: 'unknown-icon', fix: 'home' },
    { name: 'a near-miss field name inside an options array', edits: [["label: 'A'", "labl: 'A'"]], code: 'unknown-field', fix: 'label' },
    { name: 'a required field missing from an options entry', edits: [["{ value: 'a', label: 'A', icon: 'home' }", "{ value: 'a', icon: 'home' }"]], code: 'missing-field', fix: 'label' },
    { name: 'a missing required prop', edits: [['<Stat label="Sensor" value={sensor} />', '<Stat value={sensor} />']], code: 'missing-prop', fix: 'label' },
    { name: 'a raw DOM element', edits: [['<Icon name="cpu" />', '<div>x</div>']], code: 'raw-dom', fix: 'Stack' },
    { name: 'a limit exceeded', edits: [['size={14}', 'size={14} maxLines={50}']], code: 'limit-exceeded', severity: 'warning', fix: '1 and 20' },
    { name: 'a sensor outside the grant', edits: [["useSensors('cpu.*.temperature.*')", "useSensors('gpu.*')"]], code: 'missing-grant', fix: '"gpu.*"' },
    { name: 'a sensor family that does not exist', edits: [["useSensors('cpu.*.temperature.*')", "useSensors('cpus.*')"]], code: 'unknown-sensor-family', severity: 'warning', fix: 'cpu' },
    { name: 'a host outside net.fetch', edits: [['https://api.example.com/now', 'https://other.example.com/now']], code: 'missing-grant', fix: 'other.example.com' },
    { name: 'a non-https URL', edits: [['https://api.example.com/now', 'http://api.example.com/now']], code: 'bad-url', fix: 'https' },
    { name: 'a Nexus cloud host', edits: [['https://api.example.com/now', 'https://api.hellonexus.com/now']], code: 'cloud-host', severity: 'warning', fix: 'third-party' },
    { name: 'an action that is not granted', edits: [["dispatch('displays.setBrightness'", "dispatch('lighting.setMode'"]], code: 'missing-grant', fix: '"dispatch"' },
    { name: 'a misspelled action', edits: [["dispatch('displays.setBrightness'", "dispatch('displays.setBrightnes'"]], code: 'unknown-action', fix: 'displays.setBrightness' },
    { name: 'a wrong action argument name', edits: [['{ id: \'d\', value: Math.round(n) }', '{ id: \'d\', brightness: Math.round(n) }']], code: 'unknown-action-arg', severity: 'warning', fix: 'value' },
    { name: 'polling a write action', edits: [["useHostAction('displays.list'", "useHostAction('displays.setBrightness'"]], code: 'poll-write', severity: 'warning', fix: 'useDispatch' },
    { name: 'useAppData with no grant', edits: [['useHostAction, useSettings', 'useHostAction, useAppData, useSettings'], ["const dispatch = useDispatch();", "const dispatch = useDispatch();\n  useAppData('k', 1);"]], code: 'missing-capability', fix: '"appData": true' },
    { name: 'no mount call', edits: [['mount(App);', '']], code: 'no-mount', fix: 'mount(App)' },
    { name: 'fetch in the worker', edits: [["const dispatch = useDispatch();", "const dispatch = useDispatch();\n  fetch('https://api.example.com/x');"]], code: 'sandbox-global', fix: 'useFetch' },
    { name: 'localStorage in the worker', edits: [["const dispatch = useDispatch();", "const dispatch = useDispatch();\n  localStorage.getItem('x');"]], code: 'sandbox-global', fix: 'useLocalState' },
    { name: 'a page mount with the page surface off', edits: [['mount(App);', 'mount({ cell: App, page: App });']], code: 'page-not-enabled', severity: 'warning', fix: '"page": true' },
    { name: 'a setting the manifest does not define', edits: [['const { sensor }', 'const { sensr }'], ['value={sensor}', 'value={sensr}']], code: 'unknown-setting', severity: 'warning', fix: 'sensor' },
    { name: 'a newer component with no min_nexus_version', edits: [], code: 'missing-min-version', fix: schema.NEXT_RELEASE, manifest: (m) => { delete m.min_nexus_version; } },
    { name: 'a newer component with a min_nexus_version that is too low', edits: [], code: 'min-version-too-low', fix: schema.NEXT_RELEASE, manifest: (m) => { m.min_nexus_version = '3.1.11'; } },
    { name: 'an unknown topic', edits: [["useHostAction('displays.list'", "useTopic('media.nowplaying'"], ['useHostAction, useSettings', 'useHostAction, useTopic, useSettings']], code: 'unknown-topic', fix: 'media.nowPlaying' },
    { name: 'a topic with no dispatch grant', edits: [["useHostAction('displays.list'", "useTopic('media.nowPlaying'"], ['useHostAction, useSettings', 'useHostAction, useTopic, useSettings']], code: 'missing-grant', fix: 'media.nowPlaying' },
  ];
  for (const c of cases) {
    it(`reports ${c.name} as ${c.code}`, () => {
      const d = mutate(c.edits, c.manifest);
      const hit = find(d, c.code);
      expect(hit, JSON.stringify(d)).toBeDefined();
      expect(hit!.severity).toBe(c.severity ?? 'error');
      expect(hit!.fix, `${c.code} has no fix`).toContain(c.fix);
      if (c.manifest === undefined) expect(hit!.file).toBe('index.tsx');
    });
  }

  it('does not raise the version floor for a hook guarded by typeof', () => {
    const edits: [string, string][] = [
      ["useHostAction('displays.list', { refreshMs: 5000 })", "(typeof useTopic === 'function' ? useTopic('displays.list') : useHostAction('displays.list', { refreshMs: 5000 }))"],
      ['useHostAction, useSettings', 'useHostAction, useTopic, useSettings'],
      ['<Stat label="Sensor" value={sensor} />', ''], ['<Gauge value={temps.length + (weather.data?.t ?? 0)} min={0} max={100} label="x" />', ''],
      ['format="percent" unit="ms" ', ''], [', Gauge', ''], [', Stat', ''],
      ["useSensors('cpu.*.temperature.*')", "useSensor('cpu.*.temperature.*')"], ['mount, useSensors,', 'mount, useSensor,'],
    ];
    const d = mutate(edits, (m) => { m.min_nexus_version = '3.1.11'; });
    expect(codes(d)).toEqual([]);
  });

  it('reports a location (file, line, column) for every source finding', () => {
    const d = mutate([['weight="bold"', 'weight="bolder"']]);
    const hit = find(d, 'bad-enum')!;
    expect(hit.file).toBe('index.tsx');
    expect(hit.line).toBeGreaterThan(0);
  });

  it('follows relative imports', () => {
    const dir = makeApp(CLEAN_MANIFEST(), CLEAN_SOURCE.replace("mount(App);", "import { Extra } from './extra';\nmount(Extra);"));
    writeFileSync(join(dir, 'extra.tsx'), "import { Gaug } from '@hello-nexus/sdk/ui';\nexport const Extra = () => <Gaug value={1} />;\n");
    expect(find(run(dir), 'unknown-component')?.file).toBe('extra.tsx');
  });

  it('checks a namespace import and createElement calls too', () => {
    const src = `import * as UI from '@hello-nexus/sdk/ui';\nimport { mount } from '@hello-nexus/sdk';\nimport { createElement as h } from 'react';\nmount(() => h(UI.Stak, { gap: 1 }));\n`;
    expect(codes(run(makeApp(CLEAN_MANIFEST(), src)))).toContain('unknown-component');
  });
});

describe('manifest errors, each with a suggested fix', () => {
  const cases: { name: string; patch: (m: Manifest) => void; code: string; severity?: string; fix: string }[] = [
    { name: 'a size that does not exist', patch: (m) => { m.sizes = ['4x3']; }, code: 'unknown-size', fix: '4x2' },
    { name: 'a default size that is not offered', patch: (m) => { m.default_size = '4x4'; }, code: 'bad-default-size', fix: '4x4' },
    { name: 'a surface that does not exist', patch: (m) => { m.surfaces = ['desktp']; }, code: 'unknown-surface', severity: 'warning', fix: 'desktop' },
    { name: 'an id the service would refuse', patch: (m) => { m.id = 'Not An Id'; }, code: 'bad-id', fix: 'com.yourname' },
    { name: 'a wrong schema', patch: (m) => { m.schema = 'nexus.app/2'; }, code: 'bad-schema', fix: 'nexus.app/1' },
    { name: 'a missing runtime', patch: (m) => { delete m.runtime; }, code: 'bad-runtime', fix: '"sdk"' },
    { name: 'a version that is not semver', patch: (m) => { m.version = 'one'; }, code: 'bad-version', fix: '0.1.0' },
    { name: 'a URL in net.fetch', patch: (m) => { (m.capabilities as Record<string, unknown>)['net.fetch'] = ['https://api.example.com/v1']; }, code: 'bad-net-host', fix: 'api.example.com' },
    { name: 'a Nexus cloud host in net.fetch', patch: (m) => { (m.capabilities as Record<string, unknown>)['net.fetch'] = ['api.hellonexus.com']; }, code: 'cloud-host', severity: 'warning', fix: 'third-party' },
    { name: 'a sensor family that does not exist in sensors.read', patch: (m) => { (m.capabilities as Record<string, unknown>)['sensors.read'] = ['gpus.*']; }, code: 'unknown-sensor-family', severity: 'warning', fix: 'gpu' },
    { name: 'an unknown action in dispatch', patch: (m) => { (m.capabilities as Record<string, unknown>).dispatch = ['displays.setBrightnes']; }, code: 'unknown-action', severity: 'warning', fix: 'displays.setBrightness' },
    { name: 'an unknown capability', patch: (m) => { (m.capabilities as Record<string, unknown>).appdata = true; }, code: 'unknown-capability', severity: 'warning', fix: 'appData' },
    { name: 'a capability of the wrong type', patch: (m) => { (m.capabilities as Record<string, unknown>).appData = 'yes'; }, code: 'bad-capability', fix: 'true' },
    { name: 'an unknown setting type', patch: (m) => { m.settings![0].type = 'sensr'; }, code: 'bad-setting-type', fix: 'sensor' },
    { name: 'a setting default of the wrong type', patch: (m) => { m.settings = [{ key: 'n', type: 'number', label: 'N', default: 'x' }]; }, code: 'bad-setting-default', fix: 'number' },
    { name: 'a select setting with no options', patch: (m) => { m.settings = [{ key: 's', type: 'select', label: 'S', default: 'a' }]; }, code: 'bad-setting-options', fix: 'options' },
    { name: 'a duplicate setting key', patch: (m) => { m.settings!.push({ ...m.settings![0] }); }, code: 'duplicate-setting', fix: 'own key' },
    { name: 'a setting with no default', patch: (m) => { delete m.settings![0].default; }, code: 'setting-no-default', severity: 'warning', fix: 'default' },
    { name: 'a sensor setting with no sensors grant', patch: (m) => { (m.capabilities as Record<string, unknown>)['sensors.read'] = []; }, code: 'missing-capability', fix: 'sensors.read' },
    { name: 'a sensor setting default outside the grant', patch: (m) => { m.settings![0].default = 'gpu.*.temperature.*'; }, code: 'setting-outside-grant', severity: 'warning', fix: 'gpu.*' },
    { name: 'a renderer file that does not exist', patch: (m) => { m.renderers = ['renderer.mjs']; }, code: 'missing-renderer', fix: 'nexus-app build' },
  ];
  for (const c of cases) {
    it(`reports ${c.name} as ${c.code}`, () => {
      const d = mutate([], c.patch);
      const hit = find(d, c.code);
      expect(hit, JSON.stringify(d)).toBeDefined();
      expect(hit!.severity).toBe(c.severity ?? 'error');
      expect(hit!.fix, `${c.code} has no fix`).toContain(c.fix);
    });
  }

  it('reports a missing manifest and a manifest that is not JSON', () => {
    expect(codes(run(makeApp(null, CLEAN_SOURCE)))).toContain('missing-manifest');
    const dir = makeApp(null, CLEAN_SOURCE);
    writeFileSync(join(dir, 'manifest.json'), '{ nope');
    expect(codes(run(dir))).toContain('bad-json');
  });

  it('reports a folder with neither index.tsx nor widget.mjs', () => {
    expect(codes(run(makeApp(CLEAN_MANIFEST(), null)))).toContain('missing-entry');
  });
});

describe('hand-written module (Path B)', () => {
  const HEADER = "const { React, UI, SDK } = globalThis.__nexusRuntime;\nconst { createElement: h } = React;\nconst { Stack, Text } = UI;\nconst { mount, useSensors } = SDK;\n";
  const body = (extra = '', tail = 'mount(App);') => `${HEADER}${extra}\nfunction App() { useSensors('cpu.*'); return h(Stack, { gap: 4 }, h(Text, { value: 'x' })); }\n${tail}\n`;
  const manifest = () => ({ ...CLEAN_MANIFEST(), settings: undefined });
  const check = (src: string) => run(makeApp(manifest(), src, 'widget.mjs'));

  it('passes a clean module', () => expect(check(body())).toEqual([]));
  it('rejects import statements', () => expect(codes(check(`import { mount } from '@hello-nexus/sdk';\n${body()}`))).toContain('no-imports'));
  it('rejects export statements', () => expect(codes(check(`${body()}export default App;\n`))).toContain('no-exports'));
  it('requires mount', () => expect(codes(check(body('', '')))).toContain('no-mount'));
  it('checks components read from UI', () => {
    const src = body().replace('const { Stack, Text } = UI;', 'const { Stak, Text } = UI;').replace('h(Stack,', 'h(Stak,');
    expect(find(check(src), 'unknown-component')?.fix).toContain('Stack');
  });
  it('checks props passed to createElement', () => {
    expect(codes(check(body().replace('gap: 4', "gap: '4'")))).toContain('bad-type');
    expect(codes(check(body().replace("{ value: 'x' }", "{ value: 'x', color: 'red' }")))).toContain('unknown-prop');
  });
  it('flags a raw DOM tag', () => expect(codes(check(body().replace('h(Stack,', "h('div',")))).toContain('raw-dom'));
  it('checks grants', () => expect(codes(check(body().replace("'cpu.*'", "'gpu.*'")))).toContain('missing-grant'));
});

describe('command line', () => {
  const cli = (args: string[]) => {
    const r = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });
    return { code: r.status, out: r.stdout, err: r.stderr };
  };

  it('exits 0 and prints ok for a clean app', () => {
    const r = cli(['validate', makeApp(CLEAN_MANIFEST(), CLEAN_SOURCE)]);
    expect(r.code).toBe(0);
    expect(r.out).toContain('validates');
    expect(r.err).toBe('');
  });

  it('exits 1 and prints each error with its code and fix', () => {
    const r = cli(['validate', makeApp(CLEAN_MANIFEST(), CLEAN_SOURCE.replace('Gauge', 'Gaug').replace('Gauge', 'Gaug'))]);
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/^error: unknown component `Gaug` \(index\.tsx:\d+:\d+\) \[unknown-component\]$/m);
    expect(r.err).toContain('  fix: did you mean `Gauge`?');
  });

  it('exits 2 for a folder that does not exist', () => {
    const r = cli(['validate', join(tmpdir(), 'nexus-validate-no-such-dir')]);
    expect(r.code).toBe(2);
    const j = cli(['validate', join(tmpdir(), 'nexus-validate-no-such-dir'), '--json']);
    expect(j.code).toBe(2);
    expect(JSON.parse(j.out)).toMatchObject({ ok: false });
  });

  it('prints one JSON document on stdout and nothing on stderr with --json', () => {
    const r = cli(['validate', makeApp(CLEAN_MANIFEST(), CLEAN_SOURCE.replace('weight="bold"', 'weight="bolder"')), '--json']);
    expect(r.code).toBe(1);
    expect(r.err).toBe('');
    const j = JSON.parse(r.out);
    expect(j).toMatchObject({ ok: false, errors: 1, warnings: 0, sourceChecked: true });
    expect(j.diagnostics[0]).toMatchObject({ severity: 'error', code: 'bad-enum', file: 'index.tsx' });
    expect(j.diagnostics[0].fix).toContain('bold');
  });

  it('reports ok with --json for a clean app', () => {
    const r = cli(['validate', makeApp(CLEAN_MANIFEST(), CLEAN_SOURCE), '--json']);
    expect(r.code).toBe(0);
    expect(JSON.parse(r.out)).toMatchObject({ ok: true, errors: 0, warnings: 0 });
  });

  it('warns, and still exits 0, when only warnings are found', () => {
    const r = cli(['validate', makeApp({ ...CLEAN_MANIFEST(), surfaces: ['desktp'] }, CLEAN_SOURCE)]);
    expect(r.code).toBe(0);
    expect(r.err).toContain('warn: unknown surface "desktp"');
    expect(r.out).toContain('(1 warning)');
  });
});

describe('catalog', () => {
  const catalog = JSON.parse(read(join(SDK, 'docs', 'catalog.json')));
  type Component = { name: string; element: string; example: string; props: { name: string; kind: string }[]; events: { prop: string }[]; takesChildren: boolean };

  it('holds exactly the components the SDK exports, with props, events, children and an example each', () => {
    const exported = gen.extractUi().components.map((c: { name: string }) => c.name).sort();
    expect(catalog.components.map((c: Component) => c.name).sort()).toEqual(exported);
    for (const c of catalog.components as Component[]) {
      expect(c.element, c.name).toMatch(/^ui-[a-z]+$/);
      expect(c.example, c.name).toContain(`<${c.name}`);
    }
  });

  it('is valid for every example: each one imports, renders and validates with nothing to report', () => {
    for (const c of catalog.components as Component[]) {
      const m = CLEAN_MANIFEST();
      m.capabilities = { mediaImport: ['/media/upload'], config: false, code: 'worker' };
      delete m.settings;
      const src = `import { mount } from '@hello-nexus/sdk';\nimport { ${c.name}, Text } from '@hello-nexus/sdk/ui';\nmount(() => (${c.example}));\nvoid Text;\n`;
      expect(run(makeApp(m, src)), c.name).toEqual([]);
    }
  });

  it('lists every icon, hook, action, topic, capability, size and surface', () => {
    expect(catalog.icons.length).toBeGreaterThan(100);
    expect(catalog.hooks.map((h: { name: string }) => h.name)).toEqual(gen.extractHooks().map((h: { name: string }) => h.name));
    expect(catalog.dispatchActions.map((a: { name: string }) => a.name)).toEqual(JSON.parse(read(gen.ACTIONS_JSON)).map((a: { name: string }) => a.name));
    for (const a of catalog.dispatchActions) expect(a.requiredGrant).toMatchObject({ capability: 'dispatch', entry: a.name });
    expect(catalog.topics.map((t: { name: string }) => t.name).sort()).toEqual(['audio.mixer', 'audio.volume', 'cooling.state', 'displays.list', 'focus.state', 'fps.current', 'homeAssistant.entities', 'lighting.state', 'media.nowPlaying', 'profiles.list']);
    expect(catalog.manifest.capabilities.map((c: { key: string }) => c.key)).toEqual(schema.CAPABILITY_FIELDS.map((c: { key: string }) => c.key));
    expect(catalog.manifest.sizes).toEqual(schema.KNOWN_SIZES);
    expect(catalog.manifest.surfaces).toEqual(schema.KNOWN_SURFACES);
    expect(catalog.sensors.families).toEqual(['cpu', 'gpu', 'memory', 'motherboard', 'network', 'process', 'storage']);
    for (const h of catalog.hooks) if (h.requires) expect(schema.CAPABILITY_FIELDS.map((c: { key: string }) => c.key), h.name).toContain(h.requires);
  });

  it('reads limits from the host helpers, and the version floor from schema.mjs', () => {
    expect(catalog.limits['Sparkline.height']).toEqual({ min: 8, max: 200 });
    expect(catalog.limits['InfoRows.rows']).toEqual({ maxItems: 100 });
    const since = (name: string) => catalog.components.find((c: { name: string }) => c.name === name).since;
    expect(since('Stat')).toBe(schema.SINCE.Stat);
    expect(schema.SINCE.Stat).toBe(`${schema.NEXT_RELEASE}-0`);
    expect(since('Stack')).toBeUndefined();
    expect(catalog.components.find((c: { name: string }) => c.name === 'Slider').props.find((p: { name: string }) => p.name === 'format').since).toBe(schema.SINCE['Slider.format']);
  });

  it('describes enum values, defaults and icon-name props', () => {
    const prop = (comp: string, name: string) => catalog.components.find((c: { name: string }) => c.name === comp).props.find((p: { name: string }) => p.name === name);
    expect(prop('Stack', 'direction')).toMatchObject({ kind: 'enum', values: ['row', 'column'] });
    expect(prop('Sparkline', 'height').default).toBe(24);
    expect(prop('Button', 'icon').iconName).toBe(true);
    expect(prop('Select', 'options').item.fields.find((f: { name: string }) => f.name === 'icon').iconName).toBe(true);
    expect(prop('Text', 'tone').kind).toBe('color');
    expect(prop('Button', 'tone').kind).toBe('tone');
  });

  it('has no em dashes, en dashes or middle dots', () => {
    expect(new RegExp(`[${String.fromCharCode(0x2014, 0x2013, 0xb7)}]`).test(read(join(SDK, 'docs', 'catalog.json')))).toBe(false);
  });

  it('does not call an object incomplete or wrong when it may carry data the author did not write', () => {
    const entry = "{ value: 'a', label: 'A', icon: 'home' }";
    // an extra field on an otherwise complete entry, a spread, and a computed key that supplies the field
    expect(codes(mutate([[entry, "{ value: 'a', label: 'A', icon: 'home', extra: 1 }"]]))).not.toContain('unknown-field');
    expect(codes(mutate([[entry, "{ ...rest, extra: 1 }"]]))).not.toContain('missing-field');
    expect(codes(mutate([[entry, "{ ['value']: 'a', label: 'A', icon: 'home' }"]]))).not.toContain('unknown-field');
    expect(codes(mutate([[entry, "{ ['label']: 'A', value: 'a' }"]]))).not.toContain('missing-field');
    expect(codes(mutate([[entry, "{ [k]: 'A', value: 'a' }"]]))).not.toContain('missing-field');
  });

  it('ships in the npm package, beside the CLI that reads it', () => {
    const build = read(join(SDK, 'publish', 'build.mjs'));
    expect(build).toContain("'validate.mjs'");
    // validate.mjs imports it, so a package without it fails on load.
    expect(build).toContain("'contractText.mjs'");
    expect(build).toContain("'analyze.mjs'");
    expect(read(join(SDK, 'cli', 'validate.mjs'))).toContain("from './contractText.mjs'");
    expect(read(join(SDK, 'cli', 'validate.mjs'))).toContain("from './analyze.mjs'");
    expect(build).toContain('catalog.json');
    expect(JSON.parse(read(join(SDK, 'publish', 'package.json'))).exports['./catalog.json']).toBe('./cli/catalog.json');
  });

  it('lists the recipes', () => {
    expect(catalog.recipes.map((r: { name: string }) => r.name)).toEqual(gen.listRecipes());
    for (const r of catalog.recipes) expect(r.whenToUse.length, r.name).toBeGreaterThan(40);
  });
});

describe('validator vocabulary', () => {
  const catalog = JSON.parse(read(join(SDK, 'docs', 'catalog.json')));

  it('only suggests props and events that exist', () => {
    const names = new Set<string>();
    for (const c of catalog.components) {
      for (const p of c.props) names.add(p.name);
      for (const e of c.events) names.add(e.prop);
    }
    for (const [from, to] of Object.entries(v.PROP_ALIASES as Record<string, string>)) {
      expect(names.has(to), `${from} -> ${to}`).toBe(true);
    }
  });

  it('suggests the nearest name and nothing for a stranger', () => {
    expect(v.closest('Gaug', ['Gauge', 'Stack'])).toBe('Gauge');
    expect(v.closest('Home', ['home', 'cpu'])).toBe('home');
    expect(v.closest('zzzzzzzz', ['Gauge', 'Stack'])).toBeUndefined();
  });

  it('matches sensor grants the way the host does', () => {
    expect(v.globMatch('cpu.*', 'cpu.intelcpu.0.temperature.0')).toBe(true);
    expect(v.globMatch('cpu.*', 'cpu.*.temperature.*')).toBe(true);
    expect(v.globMatch('gpu.*', 'cpu.x')).toBe(false);
    expect(v.globMatch('CPU.*', 'cpu.x')).toBe(true);
  });

  it('documents only error codes the validator can raise', () => {
    const doc = read(join(SDK, 'docs', 'guide', 'ai-authoring.md'));
    const source = read(join(SDK, 'cli', 'validate.mjs')) + read(join(SDK, 'cli', 'analyze.mjs')) + read(join(SDK, 'cli', 'contractText.mjs'));
    const table = doc.slice(doc.indexOf('## The mistakes agents make most'), doc.indexOf('## Validator reference'));
    const named = [...table.matchAll(/`([a-z]+(?:-[a-z]+)+)`/g)].map((m) => m[1]);
    expect(named.length).toBeGreaterThan(10);
    for (const code of named) expect(source, code).toContain(`'${code}'`);
  });
});

describe('recipes', () => {
  it('each has a one paragraph README and a manifest named for its folder', () => {
    for (const name of gen.listRecipes() as string[]) {
      const dir = join(SDK, 'docs', 'guide', 'recipes', name);
      expect(read(join(dir, 'README.md')).trim().includes('\n\n'), `${name} README is more than one paragraph`).toBe(false);
      expect(JSON.parse(read(join(dir, 'manifest.json'))).id).toBe(`com.example.${name}`);
    }
  });

  it('cover the shapes an agent needs', () => {
    const names = gen.listRecipes() as string[];
    expect(names.length).toBeGreaterThanOrEqual(6);
    expect(names.length).toBeLessThanOrEqual(30);
    const all = names.map((n) => read(join(SDK, 'docs', 'guide', 'recipes', n, n === 'hand-written-sensor' ? 'widget.mjs' : 'index.tsx'))).join('\n');
    for (const needle of ['useSensors', "useTopic<NowPlaying | null>('media.nowPlaying')", "typeof useTopic === 'function'", 'useDispatch', 'useTick', 'InfoRows', 'Tabs', 'Pager', 'Chart', 'useSettings', '__nexusRuntime']) {
      expect(all, needle).toContain(needle);
    }
    expect(read(join(SDK, 'docs', 'guide', 'recipes', 'settings-driven', 'manifest.json'))).toContain('"type": "sensor"');
  });

  it('is checked for real: a typo introduced into a recipe is caught', () => {
    const src = read(join(SDK, 'docs', 'guide', 'recipes', 'system-monitor', 'index.tsx')).replace('Gauge', 'Gaug').replace('Gauge', 'Gaug');
    const dir = makeApp(JSON.parse(read(join(SDK, 'docs', 'guide', 'recipes', 'system-monitor', 'manifest.json'))), src);
    expect(codes(run(dir))).toContain('unknown-component');
  });
});

describe('review fixes', () => {
  it('reads a parenthesized hook call without crashing', () => {
    for (const call of ["(useSensor)('cpu.x')", "(useSensor)!('cpu.x')"]) {
      const src = `import { mount, useSensor } from '@hello-nexus/sdk';\nmount(() => { ${call}; return null; });\n`;
      expect(codes(run(makeApp(CLEAN_MANIFEST(), src)))).toEqual([]);
    }
    const ns = `import * as SDK from '@hello-nexus/sdk';\nSDK.mount(() => { (SDK.useSensor)('gpu.x'); return null; });\n`;
    expect(codes(run(makeApp(CLEAN_MANIFEST(), ns)))).toContain('missing-grant');
  });

  describe('Nexus cloud hosts', () => {
    const hyte = (): Manifest => ({
      schema: 'nexus.app/1', id: 'com.hyte.account', name: 'HYTE', version: '0.2.0', runtime: 'sdk', page: true, surfaces: ['dashboard'], sizes: ['2x2'], default_size: '2x2',
      capabilities: { 'sensors.read': [], 'net.fetch': ['api.hellonexus.com', 'hyte.com', '*.hyte.com'], dispatch: ['system.openUrl', 'devices.list'], config: false, code: 'worker', telemetry: true },
    });
    const fetchSrc = "import { mount, useFetch } from '@hello-nexus/sdk';\nmount(() => { useFetch('https://api.hellonexus.com/x'); return null; });\n";

    it('is a warning for a first-party id, so a release is not blocked', () => {
      const d = run(makeApp(hyte(), fetchSrc));
      expect(d.filter((x) => x.code === 'cloud-host').map((x) => x.severity)).toEqual(['warning', 'warning']);
      expect(d.some((x) => x.severity === 'error')).toBe(false);
      const r = spawnSync(process.execPath, [CLI, 'validate', makeApp(hyte(), fetchSrc)], { encoding: 'utf8' });
      expect(r.status).toBe(0);
    });

    it('is an error for an id under local., which can only be side-loaded or Wingman', () => {
      const m = hyte();
      m.id = 'local.wingman.clock';
      const d = run(makeApp(m, fetchSrc));
      expect(d.filter((x) => x.code === 'cloud-host').map((x) => x.severity)).toEqual(['error', 'error']);
    });
  });

  it('says the installed typescript is unsupported when that is why source checks were skipped', () => {
    const dir = makeApp(CLEAN_MANIFEST(), CLEAN_SOURCE);
    mkdirSync(join(dir, 'node_modules', 'typescript'), { recursive: true });
    writeFileSync(join(dir, 'node_modules', 'typescript', 'package.json'), JSON.stringify({ name: 'typescript', version: '4.9.0', main: 'index.js' }));
    writeFileSync(join(dir, 'node_modules', 'typescript', 'index.js'), "exports.version = '4.9.0';\n");
    const bases = [pathToFileURL(join(dir, 'package.json')).href];
    const d = v.validateApp(dir, { typescriptBases: bases });
    expect(d.sourceChecked).toBe(false);
    const w = find(d.diagnostics, 'source-skipped')!;
    expect(w.message).toContain('typescript 4.9.0 is unsupported');
    const none = v.validateApp(makeApp(CLEAN_MANIFEST(), CLEAN_SOURCE), { typescriptBases: [] });
    expect(find(none.diagnostics, 'source-skipped')!.message).toContain('could not be found');
    expect(JSON.parse(read(join(SDK, 'publish', 'package.json'))).peerDependencies.typescript).toBe('>=5.0.0 <7.0.0');
  });

  it('follows export * and export { x } from re-exports', () => {
    for (const reexport of ["export * from './extra';", "export { Extra } from './extra';"]) {
      const dir = makeApp(CLEAN_MANIFEST(), CLEAN_SOURCE.replace('mount(App);', "import { Extra } from './barrel';\nmount(Extra);"));
      writeFileSync(join(dir, 'barrel.ts'), `${reexport}\n`);
      writeFileSync(join(dir, 'extra.tsx'), "import { Gaug } from '@hello-nexus/sdk/ui';\nexport const Extra = () => <Gaug value={1} />;\n");
      expect(find(run(dir), 'unknown-component')?.file, reexport).toBe('extra.tsx');
    }
  });

  it('floors a version at the lowest prerelease, which admits that release betas', () => {
    expect(schema.SINCE.Stat).toBe('3.1.13-0');
    const withMin = (min: string) => codes(mutate([], (m) => { m.min_nexus_version = min; }));
    expect(withMin('3.1.13-beta.1')).toEqual([]);
    expect(withMin('3.1.13')).toEqual([]);
    expect(withMin('3.1.12')).toContain('min-version-too-low');
    expect(find(mutate([], (m) => { delete m.min_nexus_version; }), 'missing-min-version')!.fix).toContain('3.1.13-0');
  });

  it('floors a Chart series literal that uses candles, the candle mode or the bar mode', () => {
    const old = (): Manifest => { const x = CLEAN_MANIFEST(); x.min_nexus_version = '3.1.11'; x.capabilities = { config: false, code: 'worker' }; delete x.settings; return x; };
    const app = (series: string) => `import { mount } from '@hello-nexus/sdk';\nimport { Stack } from '@hello-nexus/sdk/ui';\nmount(() => <Stack>{null}</Stack>);\nexport const series = ${series};\n`;
    for (const series of ["[{ candles: [] }]", "[{ mode: 'candle', candles: [] }]", "[{ values: [1], mode: 'bar' }]", "[{ x: [1], mode: 'bar' }]"]) {
      expect(codes(run(makeApp(old(), app(series)))), series).toContain('min-version-too-low');
    }
    expect(find(run(makeApp(old(), app("[{ values: [1], mode: 'bar' }]"))), 'min-version-too-low')!.message).toContain('Chart.series.mode=bar');
    // A bare mode key elsewhere does not raise the floor, and a modern floor passes.
    expect(codes(run(makeApp(old(), app("{ mode: 'bar' }")))), 'bare mode').toEqual([]);
    expect(codes(run(makeApp(old(), app("[{ values: [1], mode: 'line' }]"))))).toEqual([]);
    const fresh = old(); fresh.min_nexus_version = schema.NEXT_RELEASE + '-0';
    expect(codes(run(makeApp(fresh, app("[{ mode: 'candle', candles: [] }]"))))).toEqual([]);
  });

  it('fails generation when a value floor names a series key the SDK no longer has', () => {
    const floors = schema.VALUE_SINCE as { name: string; key: string; since: string }[];
    floors.push({ name: 'Chart.series.gone', key: 'gone', since: schema.SINCE.Stat });
    try { expect(() => gen.generate()).toThrow(/VALUE_SINCE/); } finally { floors.pop(); }
    expect(() => gen.generate()).not.toThrow();
  });

  it('fails generation for a name new since the baseline with no SINCE entry, and for a stale entry', () => {
    const since = schema.SINCE as Record<string, string>;
    const saved = since.Stat;
    delete since.Stat;
    try { expect(() => gen.generate()).toThrow(/with no version floor[\s\S]*Stat/); } finally { since.Stat = saved; }
    since.Stack = saved;
    try { expect(() => gen.generate()).toThrow(/baseline/); } finally { delete since.Stack; }
    since.NoSuchComponent = saved;
    try { expect(() => gen.generate()).toThrow(/no longer has/); } finally { delete since.NoSuchComponent; }
    expect(() => gen.generate()).not.toThrow();
  });

  it('does not warn about setInterval', () => {
    const src = "import { mount } from '@hello-nexus/sdk';\nmount(() => { const t = setInterval(() => 1, 1000); clearInterval(t); return null; });\n";
    expect(codes(run(makeApp(CLEAN_MANIFEST(), src)))).toEqual([]);
  });

  it('limits the typeof exemption to calls inside the guarded branch', () => {
    const m = (): Manifest => { const x = CLEAN_MANIFEST(); x.min_nexus_version = '3.1.11'; x.capabilities = { dispatch: ['displays.list'], config: false, code: 'worker' }; delete x.settings; return x; };
    const guarded = "import { mount, useHostAction, useTopic } from '@hello-nexus/sdk';\nconst use = typeof useTopic === 'function' ? () => useTopic('displays.list') : () => useHostAction('displays.list');\nmount(() => { use(); return null; });\n";
    expect(codes(run(makeApp(m(), guarded)))).toEqual([]);
    const negated = guarded.replace("typeof useTopic === 'function'", "typeof useTopic !== 'function'").replace("() => useTopic('displays.list') : () => useHostAction('displays.list')", "() => useHostAction('displays.list') : () => useTopic('displays.list')");
    expect(codes(run(makeApp(m(), negated)))).toEqual([]);
    const unguardedToo = guarded.replace('mount(() => {', "mount(() => { useTopic('displays.list');");
    expect(codes(run(makeApp(m(), unguardedToo)))).toContain('min-version-too-low');
    const wrongBranch = guarded.replace("() => useTopic('displays.list') : () => useHostAction('displays.list')", "() => useHostAction('displays.list') : () => useTopic('displays.list')");
    expect(codes(run(makeApp(m(), wrongBranch)))).toContain('min-version-too-low');
  });

  it('exits 3 for an internal failure, and 2 for misuse', () => {
    const dir = makeApp(CLEAN_MANIFEST(), CLEAN_SOURCE);
    let thrown: { exitCode?: number } | undefined;
    try { v.validateApp(dir, { catalog: { components: [] } }); } catch (e) { thrown = e as { exitCode?: number }; }
    expect(thrown?.exitCode).toBe(3);
    const run2 = (args: string[]) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });
    expect(run2(['validate', dir, '--jsno']).status).toBe(2);
    expect(run2(['frobnicate']).status).toBe(2);
  });

  it('ships the recipes the catalog points at, and pins sensor ids in them', () => {
    const catalog = JSON.parse(read(join(SDK, 'docs', 'catalog.json')));
    for (const r of catalog.recipes) {
      expect(r.packagePath).toBe(`recipes/${r.name}`);
      expect(r.repoPath).toBe(`sdk/docs/guide/recipes/${r.name}`);
    }
    expect(read(join(SDK, 'publish', 'build.mjs'))).toContain("'recipes'");
    expect(JSON.parse(read(join(SDK, 'publish', 'package.json'))).files).toContain('recipes');
    for (const name of gen.listRecipes() as string[]) {
      const dir = join(SDK, 'docs', 'guide', 'recipes', name);
      const src = read(join(dir, name === 'hand-written-sensor' ? 'widget.mjs' : 'index.tsx'));
      expect(src, name).not.toMatch(/useSensor\(\s*sensor\s*\)/);
    }
  });
});
