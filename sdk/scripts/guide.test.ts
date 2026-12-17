// @vitest-environment node
// Keeps the developer guide (sdk/docs/guide) true: the generated reference is fresh,
// every example builds and validates, and the CLI and publish script agree with the docs.

import { describe, it, expect } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { transformSync } from 'esbuild';
// @ts-expect-error the generator is plain ESM with no type declarations
import * as gen from './gen-reference.mjs';
// @ts-expect-error plain ESM with no type declarations
import * as schema from '../cli/schema.mjs';

const SDK = join(dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = join(SDK, '..');
const CLI = join(SDK, 'cli', 'nexus-app.mjs');
const GUIDE = join(SDK, 'docs', 'guide');
const EXAMPLES: string[] = gen.listExamples();
const RECIPES: string[] = gen.listRecipes();
// Examples and recipes are held to the same bar: they validate, build, run and type-check.
const CASES = [
  ...EXAMPLES.map((name) => ({ name, label: name, src: join(GUIDE, 'examples', name) })),
  ...RECIPES.map((name) => ({ name, label: `recipe ${name}`, src: join(GUIDE, 'recipes', name) })),
];

const read = (p: string) => readFileSync(p, 'utf8');
const tmp = () => mkdtempSync(join(tmpdir(), 'nexus-guide-'));
function cli(args: string[]) {
  const r = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr };
}
function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    if (n === 'node_modules' || n === 'dist') continue;
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

describe('generated reference', () => {
  it('is up to date (run: node sdk/scripts/gen-reference.mjs)', () => {
    expect(gen.staleFiles()).toEqual([]);
  });

  it('writes llms-full.md as the whole guide, in order', () => {
    const full = read(join(GUIDE, 'llms-full.md'));
    let at = 0;
    for (const page of gen.GUIDE_PAGES as string[]) {
      const heading = read(join(GUIDE, page)).split('\n')[0];
      const i = full.indexOf(heading, at);
      expect(i, `${page} missing from llms-full.md`).toBeGreaterThanOrEqual(at);
      at = i;
    }
    expect(full).toContain('Work in progress');
    expect(full).toContain(gen.sdkVersion());
    expect(full).toContain('(preview, SDK protocol');
  });

  it('documents every component and hook the SDK exports', () => {
    const { components } = gen.extractUi();
    const components_md = read(join(GUIDE, 'components.md'));
    for (const c of components) expect(components_md, c.name).toContain(`#### \`${c.name}\``);
    const hooks_md = read(join(GUIDE, 'hooks.md'));
    for (const h of gen.extractHooks()) expect(hooks_md, h.name).toContain(`\`${h.name}`);
  });

  it('lists the dispatch actions with no placeholders, and the host action matches the web host', () => {
    const actions = JSON.parse(read(gen.ACTIONS_JSON)) as { name: string; origin: string; args: string; result: string; notes: string }[];
    expect(actions.length).toBeGreaterThan(0);
    for (const a of actions) {
      expect(JSON.stringify(a), a.name).not.toContain('TODO');
      expect(['service', 'host']).toContain(a.origin);
    }
    expect(new Set(actions.map((a) => a.name)).size).toBe(actions.length);
    const hostSrc = read(join(ROOT, 'src', 'sandbox', 'appDispatch.ts'));
    const hostName = /SUPPORT_BUNDLE_ACTION\s*=\s*'([^']+)'/.exec(hostSrc)?.[1];
    expect(actions.filter((a) => a.origin === 'host').map((a) => a.name)).toEqual([hostName]);
  });

  it('refreshes the action list from a service checkout path', () => {
    const dir = tmp();
    const actionsDir = join(dir, 'svc', 'src', 'Widgets', 'AppActions');
    mkdirSync(actionsDir, { recursive: true });
    writeFileSync(join(actionsDir, 'A.cs'), 'registry.Register("screentime.today", x);\nregistry.Register("brand.new", y);\n');
    const json = join(dir, 'actions.json');
    writeFileSync(json, JSON.stringify([
      { name: 'screentime.today', kind: 'read', origin: 'service', args: 'none', result: 'r', notes: '' },
      { name: 'gone.action', kind: 'read', origin: 'service', args: 'none', result: 'r', notes: '' },
      { name: 'diagnostics.supportBundle', kind: 'write', origin: 'host', args: 'none', result: 'r', notes: '' },
    ]));
    const r = gen.refreshActions(join(dir, 'svc'), json);
    expect(r.added).toEqual(['brand.new']);
    expect(r.dropped).toEqual(['gone.action']);
    const out = JSON.parse(read(json)) as { name: string; notes: string }[];
    expect(out.map((a) => a.name)).toEqual(['screentime.today', 'diagnostics.supportBundle', 'brand.new']);
    expect(out[2].notes).toContain('TODO');
  });

  it('reads argument and result fields from a service descriptor and renders them', () => {
    const dir = tmp();
    const actionsDir = join(dir, 'svc', 'src', 'Widgets', 'AppActions');
    mkdirSync(actionsDir, { recursive: true });
    writeFileSync(join(actionsDir, 'A.cs'), 'registry.Register("displays.setBrightness", x);\n');
    writeFileSync(join(dir, 'svc', 'app-actions.json'), JSON.stringify({ actions: [
      { name: 'displays.setBrightness', kind: 'write', args: [{ name: 'id', type: 'string' }, { name: 'value', type: 'integer' }], result: [{ name: 'brightness', type: 'integer' }] },
      { name: 'new.action', kind: 'read', args: [], result: null, notes: 'Brand new.' },
    ] }));
    const json = join(dir, 'actions.json');
    writeFileSync(json, JSON.stringify([{ name: 'displays.setBrightness', kind: 'write', origin: 'service', args: 'old text', result: 'old', notes: 'keep me' }]));
    const r = gen.refreshActions(join(dir, 'svc'), json);
    expect(r.descriptor).toBe(true);
    expect(r.added).toEqual(['new.action']);
    const out = JSON.parse(read(json)) as { name: string; argFields: unknown[]; resultFields?: unknown[]; args: string; notes: string }[];
    expect(out[0].argFields).toEqual([{ name: 'id', type: 'string' }, { name: 'value', type: 'integer' }]);
    expect(out[0].args).toBe('old text');
    expect(out[0].notes).toBe('keep me');
    expect(out[1].argFields).toEqual([]);
    expect(out[1].resultFields).toBeUndefined();
    expect(JSON.stringify(out[1])).not.toContain('TODO');
  });

  it('refuses to refresh from a path that is not a service checkout', () => {
    expect(() => gen.refreshActions(tmp())).toThrow(/does not exist/);
  });
});

describe('workspace typography', () => {
  it('has no em dashes, en dashes or middle dots in the SDK docs, scripts and examples', () => {
    const banned = new RegExp(`[${String.fromCharCode(0x2014, 0x2013, 0xb7)}]`);
    const files = [...walk(GUIDE), ...walk(join(SDK, 'scripts')), ...walk(join(SDK, 'cli')),
      join(SDK, 'README.md'), join(SDK, 'SDK-GAPS.md'), join(SDK, 'docs', 'CAPABILITIES.md'), join(SDK, 'publish', 'README.md')]
      .filter((f) => !f.endsWith('.test.ts'));
    for (const f of files) expect(banned.test(read(f)), relative(ROOT, f)).toBe(false);
  });
});

describe('examples', () => {
  it('has at least one Path A and one Path B example', () => {
    expect(EXAMPLES.some((n) => existsSync(join(GUIDE, 'examples', n, 'index.tsx')))).toBe(true);
    expect(EXAMPLES.some((n) => !existsSync(join(GUIDE, 'examples', n, 'index.tsx')) && existsSync(join(GUIDE, 'examples', n, 'widget.mjs')))).toBe(true);
  });

  // The runtime a worker sees, stubbed: components are markers, unknown names throw (so a
  // misspelled component fails here), hooks return inert values.
  function smokeRender(widgetPath: string, manifest: { settings?: { key: string; default?: unknown }[] }) {
    const ui = gen.extractUi();
    const uiNames = new Set<string>(ui.components.map((c: { name: string }) => c.name));
    const hookNames = new Set<string>(gen.extractHooks().map((h: { name: string }) => h.name));
    const defaults = Object.fromEntries((manifest.settings ?? []).map((s) => [s.key, s.default]));
    const mounted: Record<string, () => unknown> = {};
    const strict = (label: string, names: Set<string>, make: (n: string) => unknown) =>
      new Proxy({}, { get: (_t, n: string) => { if (!names.has(n)) throw new Error(`${label}.${n} does not exist`); return make(n); } });
    const element = (type: unknown, props: unknown, ...children: unknown[]) => ({ type, props, children });
    const SDK = strict('SDK', hookNames, (n) => {
      if (n === 'mount') return (app: unknown) => { Object.assign(mounted, typeof app === 'function' ? { cell: app } : app); };
      if (n === 'useSettings') return () => defaults;
      if (n === 'useLocalState') return (d: unknown) => [d, () => {}];
      if (n === 'useHostAction') return () => ({ data: undefined, loading: true });
      if (n === 'useTopic') return () => ({ data: undefined, error: undefined, loading: true });
      if (n === 'useSensors') return () => [];
      if (n === 'useLatest') return (value: unknown) => ({ current: value });
      if (n === 'useDispatch') return () => async () => null;
      if (n === 'useFetch') return () => ({ data: undefined, error: undefined, loading: true });
      if (n === 'useTick') return () => 1_700_000_000_000;
      if (n === 'useSize') return () => ({ width: 200, height: 200 });
      return () => undefined;
    });
    const UI = strict('UI', uiNames, (n) => `ui:${n}`);
    const runtime = {
      React: { createElement: element, useState: (v: unknown) => [v, () => {}], useEffect: () => {}, useRef: (v: unknown) => ({ current: v }) },
      JsxRuntime: { jsx: (t: unknown, p: { children?: unknown }) => element(t, p), jsxs: (t: unknown, p: { children?: unknown }) => element(t, p), jsxDEV: element, Fragment: 'fragment' },
      UI, SDK,
    };
    // The module has no imports or exports once built (or by construction), so it runs as a function body.
    new Function('globalThis', read(widgetPath))({ __nexusRuntime: runtime, Date, String, Math, Number });
    expect(Object.keys(mounted).length, 'mount() was never called').toBeGreaterThan(0);
    for (const [surface, App] of Object.entries(mounted)) {
      const tree = (App as () => { type: unknown })();
      expect(tree, `${surface} rendered nothing`).toBeTruthy();
    }
  }

  for (const { name, label, src } of CASES) {
    describe(label, () => {
      const manifest = JSON.parse(read(join(src, 'manifest.json')));
      const pathA = existsSync(join(src, 'index.tsx'));

      it('has a manifest whose id matches its folder and that validates without warnings', () => {
        expect(manifest.id).toBe(`com.example.${name}`);
        expect(manifest.schema).toBe('nexus.app/1');
        expect(manifest.runtime).toBe('sdk');
        for (const host of manifest.capabilities?.['net.fetch'] ?? []) expect(host).not.toMatch(/hellonexus/i);
        const r = cli(['validate', src]);
        expect(r.err).toBe('');
        expect(r.code).toBe(0);
        expect(r.out).toContain('validates');
      });

      if (pathA) {
        it('builds with the CLI and the bundle runs against the host runtime', () => {
          const dir = join(tmp(), name);
          cpSync(src, dir, { recursive: true });
          const r = cli(['build', dir]);
          expect(r.err).toBe('');
          expect(r.code).toBe(0);
          expect(r.out).toContain('widget.mjs');
          const widget = read(join(dir, 'widget.mjs'));
          expect(widget).toContain('__nexusRuntime');
          expect(widget).not.toMatch(/^\s*import[\s{*"']/m);
          for (const renderer of manifest.renderers ?? []) expect(existsSync(join(dir, renderer)), renderer).toBe(true);
          smokeRender(join(dir, 'widget.mjs'), manifest);
          expect(cli(['validate', dir]).code).toBe(0);
        }, 60_000);

        it('type-checks against the SDK source', () => {
          const files = walk(src).filter((f) => /\.(ts|tsx)$/.test(f));
          const program = ts.createProgram(files, {
            noEmit: true, strict: true, skipLibCheck: true, target: ts.ScriptTarget.ES2020,
            module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
            jsx: ts.JsxEmit.ReactJSX, lib: ['lib.es2020.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'], types: [],
            baseUrl: SDK,
            paths: {
              '@hello-nexus/sdk': ['runtime/sdk.ts'],
              '@hello-nexus/sdk/ui': ['runtime/ui.tsx'],
              '@hello-nexus/sdk/renderer': ['runtime/renderer.ts'],
            },
          });
          const diagnostics = ts.getPreEmitDiagnostics(program)
            .filter((d) => d.file && files.includes(d.file.fileName))
            .map((d) => `${relative(ROOT, d.file!.fileName)}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`);
          expect(diagnostics).toEqual([]);
        }, 60_000);
      } else {
        it('is a module with no import statements that calls mount and renders', () => {
          const code = read(join(src, 'widget.mjs'));
          expect(() => transformSync(code, { format: 'esm', loader: 'js' })).not.toThrow();
          expect(code).not.toMatch(/^\s*import[\s{*"']/m);
          expect(code).not.toMatch(/^\s*export\s/m);
          expect(code).toMatch(/\bmount\(/);
          smokeRender(join(src, 'widget.mjs'), manifest);
        });
      }
    });
  }
});

describe('author CLI', () => {
  it('prints dev in its help and header', () => {
    const r = cli([]);
    expect(r.out).toContain('dev [dir]');
    expect(read(CLI).split('\n').slice(0, 12).join('\n')).toContain('nexus-app dev');
  });

  it('accepts the audio capability and every boolean capability the docs list, without a warning', () => {
    const dir = join(tmp(), 'app');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'widget.mjs'), 'globalThis.__nexusRuntime.SDK.mount(() => null);\n');
    const caps: Record<string, unknown> = { audio: true, appData: true, telemetry: true, config: false, 'rgb.read': false, 'rgb.write': false, code: 'worker', 'sensors.read': [], 'net.fetch': [], dispatch: [], mediaImport: [] };
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ schema: 'nexus.app/1', id: 'com.example.caps', name: 'Caps', version: '1.0.0', runtime: 'sdk', capabilities: caps }));
    const ok = cli(['validate', dir]);
    expect(ok.err).toBe('');
    expect(ok.code).toBe(0);
    caps['made.up'] = true;
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ schema: 'nexus.app/1', id: 'com.example.caps', name: 'Caps', version: '1.0.0', runtime: 'sdk', capabilities: caps }));
    expect(cli(['validate', dir]).err).toContain('warn: unknown capability "made.up"');
  });

  it('documents exactly the capability keys the validator knows', () => {
    const documented = (schema.CAPABILITY_FIELDS as { key: string }[]).map((f) => f.key).sort();
    const validated = [...schema.ARRAY_CAPS, ...schema.BOOL_CAPS, 'code'].sort();
    expect(documented).toEqual(validated);
  });

  it('keeps the page and surface vocabulary the guide teaches', () => {
    const dir = join(tmp(), 'app');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'widget.mjs'), 'globalThis.__nexusRuntime.SDK.mount(() => null);\n');
    const base = { schema: 'nexus.app/1', id: 'com.example.s', name: 'S', version: '1.0.0', runtime: 'sdk' };
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ ...base, page: true, surfaces: ['desktop', 'dashboard', 'lcd-round'], sizes: ['2x4', '2x2round'] }));
    expect(cli(['validate', dir]).err).toBe('');
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ ...base, surfaces: ['cell', 'page'] }));
    expect(cli(['validate', dir]).err).toContain('unknown surface "cell"');
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ ...base, runtime: undefined }));
    expect(cli(['validate', dir]).err).toContain('manifest.runtime must be "sdk"');
  });

  it('fails validation for a missing runtime, a wrong schema and an id the service would refuse', () => {
    const dir = join(tmp(), 'app');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'widget.mjs'), 'globalThis.__nexusRuntime.SDK.mount(() => null);\n');
    const base = { schema: 'nexus.app/1', id: 'com.example.s', name: 'S', version: '1.0.0', runtime: 'sdk' };
    const run = (m: object) => { writeFileSync(join(dir, 'manifest.json'), JSON.stringify(m)); return cli(['validate', dir]); };
    expect(run(base).code).toBe(0);
    const noRuntime = run({ ...base, runtime: undefined });
    expect(noRuntime.code).toBe(1);
    expect(noRuntime.err).toContain('error: manifest.runtime must be "sdk"');
    expect(run({ ...base, schema: 'nexus.app/2' }).code).toBe(1);
    for (const id of ['Com.Example.App', 'com..example', 'com.-example', '1com.example', 'com.example-', 'nodots', `a.${'b'.repeat(130)}`]) {
      expect(run({ ...base, id }).code, id).toBe(1);
    }
    expect(run({ ...base, id: 'com.my-co.app2' }).code).toBe(0);
  }, 30_000);

  it('scaffolds a dependency range that includes the published SDK version', () => {
    const dir = join(tmp(), 'scaffold');
    const r = cli(['new', dir]);
    expect(r.code).toBe(0);
    const range = JSON.parse(read(join(dir, 'package.json'))).dependencies['@hello-nexus/sdk'] as string;
    const version = JSON.parse(read(join(SDK, 'publish', 'package.json'))).version as string;
    const [maj, min, pat] = version.split('.').map(Number);
    const [rmaj, rmin, rpat] = range.replace(/^\^/, '').split('.').map(Number);
    // Caret on 0.x pins the minor: ^0.8.0 means >=0.8.0 <0.9.0.
    expect(maj === 0 && rmaj === 0 && rmin === min && pat >= rpat, `${range} does not include ${version}`).toBe(true);
    expect(cli(['validate', dir]).err).toBe('');
  });

  it('ships every file the CLI imports in the published package', () => {
    const imports = [...read(CLI).matchAll(/from '(\.\/[\w.-]+)'/g)].map((m) => m[1].replace('./', ''));
    expect(imports).toContain('schema.mjs');
    const build = read(join(SDK, 'publish', 'build.mjs'));
    for (const f of imports) expect(build, f).toContain(`'${f}'`);
  });

  it('refuses to scaffold into a non-empty folder', () => {
    const dir = tmp();
    writeFileSync(join(dir, 'x'), '1');
    const r = cli(['new', dir]);
    expect(r.code).toBe(1);
    expect(r.err).toContain('exists and is not empty');
  });
});

describe('gen-reference CLI', () => {
  it('exits 0 on --check when the guide is fresh', () => {
    const out = execFileSync(process.execPath, [join(SDK, 'scripts', 'gen-reference.mjs'), '--check'], { encoding: 'utf8' });
    expect(out).toContain('up to date');
  });
});

describe('Wingman guide shapes', () => {
  const core = read(join(SDK, 'docs', 'wingman', 'guide.md'));
  const bundle = JSON.parse(read(join(SDK, 'docs', 'wingman', 'sections.json'))) as { sections: { name: string; text: string }[] };
  const sectionText = (name: string) => bundle.sections.find((x) => x.name === name)!.text;
  const guide = `${core}\n${bundle.sections.map((x) => x.text).join('\n')}`;
  const catalog = JSON.parse(read(join(SDK, 'docs', 'catalog.json')));
  const policy = JSON.parse(read(join(SDK, 'docs', 'wingman', 'policy.json')));

  // The public components.md "Supporting types" tables: type name -> field -> required.
  const documented = (() => {
    const md = read(join(GUIDE, 'components.md'));
    const section = md.slice(md.indexOf('### Supporting types'), md.indexOf('<!-- /gen:components -->'));
    const types = new Map<string, Map<string, boolean>>();
    let current: Map<string, boolean> | null = null;
    for (const line of section.split('\n')) {
      const head = /^#### `(\w+)`/.exec(line);
      if (head) { current = new Map(); types.set(head[1], current); continue; }
      const row = /^\| `(\w+)` \| .* \| (yes|no) \|/.exec(line);
      if (row && current) current.set(row[1], row[2] === 'yes');
    }
    return types;
  })();

  const shapesInGuide = (() => {
    const text = sectionText('shapes');
    const types = new Map<string, Map<string, boolean>>();
    let current: Map<string, boolean> | null = null;
    for (const line of text.split('\n')) {
      const head = /^- (\w+)(?::|$)/.exec(line);
      if (head) { current = new Map(); types.set(head[1], current); continue; }
      const row = /^ {2}(\w+)(\*?):/.exec(line);
      if (row && current) current.set(row[1], row[2] === '*');
    }
    return types;
  })();

  it('lists exactly the supporting types components.md documents, with the same fields and required markers', () => {
    expect(documented.size).toBeGreaterThan(15);
    expect([...shapesInGuide.keys()].sort()).toEqual([...documented.keys()].sort());
    for (const [name, fields] of documented) {
      expect(Object.fromEntries(shapesInGuide.get(name)!), name).toEqual(Object.fromEntries(fields));
    }
  });

  it('names no type that only an excluded component uses', () => {
    const offered = catalog.components.filter((c: { name: string }) => !policy.excludedComponents.includes(c.name));
    const text = JSON.stringify(offered.map((c: { props: unknown; events: unknown }) => [c.props, c.events]));
    for (const name of shapesInGuide.keys()) {
      const direct = new RegExp(`\\b${name}\\b`).test(text);
      const viaOther = [...shapesInGuide.entries()].some(([other, fields]) => other !== name && catalog.supportingTypes
        .find((t: { name: string }) => t.name === other)?.fields.some((f: { type: string }) => new RegExp(`\\b${name}\\b`).test(f.type)) && fields.size > 0);
      expect(direct || viaOther, name).toBe(true);
    }
  });

  it('lists every component components.md documents, except the ones Wingman may not use', () => {
    const md = read(join(GUIDE, 'components.md'));
    const section = md.slice(0, md.indexOf('### Supporting types'));
    const names = [...section.matchAll(/^#### `(\w+)`/gm)].map((m) => m[1]).filter((n) => !policy.excludedComponents.includes(n));
    expect(names.length).toBeGreaterThan(50);
    for (const n of names) expect(guide, n).toContain(`- ${n}(`);
  });

  it('shows the tab item fields that a widget got wrong', () => {
    expect(guide).toMatch(/- TabsTab\n {2}key\*: string\n {2}label\*: string/);
  });

  // A widget read `sessions` off the awaited dispatch and always showed 0; the envelope must be spelled out.
  it('says that an awaited dispatch gives the { ok, result } envelope, in the core and in every actions section', () => {
    expect(core).toContain('await dispatch(...) gives { ok, result }, never the result alone: check res?.ok, then read res.result.');
    expect(core).toMatch(/- useDispatch\(\).*Resolves to `\{ ok: true, result \}`.*`\{ ok: false, error \}` or `null` on failure/);
    const actions = bundle.sections.filter((x) => x.name.startsWith('actions-'));
    expect(actions.length).toBeGreaterThan(0);
    for (const x of actions) expect(x.text, x.name).toContain('await dispatch(...) wraps it: { ok: true, result } on success, { ok: false, error } or null on failure.');
  });
});

describe('Wingman guide size budget', () => {
  const dir = join(SDK, 'docs', 'wingman');
  const plan = JSON.parse(read(join(dir, 'guide-plan.json'))) as { coreMaxBytes: number; sectionMaxBytes: number; sections: { name: string; summary: string; actionGroups?: string[] }[] };
  const policy = JSON.parse(read(join(dir, 'policy.json'))) as { dispatchCeiling: string[] };
  const bundle = JSON.parse(read(join(dir, 'sections.json'))) as { sections: { name: string; text: string }[] };
  const core = read(join(dir, 'guide.md'));

  it('keeps the default guide inside the byte budget the claude CLI MCP cap needs', () => {
    expect(plan.coreMaxBytes).toBeGreaterThan(0);
    expect(Buffer.byteLength(core)).toBeLessThanOrEqual(plan.coreMaxBytes);
  });

  it('keeps every section inside its byte budget', () => {
    expect(bundle.sections.map((x) => x.name)).toEqual(plan.sections.map((x) => x.name));
    for (const x of bundle.sections) expect(Buffer.byteLength(x.text), x.name).toBeLessThanOrEqual(plan.sectionMaxBytes);
  });

  it('lists every section in the core, and every dispatch action in exactly one actions section', () => {
    for (const x of plan.sections) expect(core, x.name).toContain(`- ${x.name}: `);
    for (const n of policy.dispatchCeiling) {
      const holders = bundle.sections.filter((x) => x.text.includes(`\n- ${n} (`));
      expect(holders.map((x) => x.name), n).toHaveLength(1);
      expect(core, n).toContain(n);
    }
  });
});
