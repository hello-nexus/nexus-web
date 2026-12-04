#!/usr/bin/env node
// Generates the reference sections of the developer guide (sdk/docs/guide) from
// the SDK source, so the tables cannot drift from the code:
//
//   components and props   sdk/runtime/ui.tsx (parsed with the TypeScript compiler)
//   hooks and signatures   sdk/runtime/sdk.ts barrel -> hooks.tsx, mount.tsx, format.ts
//   manifest, capability,
//   surface and size lists sdk/cli/schema.mjs (the same lists `nexus-app validate` uses)
//   dispatch actions       sdk/docs/guide/dispatch-actions.json (checked in)
//   examples               sdk/docs/guide/examples/<name>/ (built and validated by the tests)
//   recipes                sdk/docs/guide/recipes/<name>/ (same tests as examples)
//   catalog                sdk/docs/catalog.json, built by catalog.mjs from the above, the contract and hostHelpers
//
// It rewrites every block between `<!-- gen:NAME -->` and `<!-- /gen:NAME -->` in
// the guide pages, then rebuilds sdk/docs/guide/llms-full.md (the whole guide in
// one page, for AI agents).
//
//   node sdk/scripts/gen-reference.mjs                     rewrite the guide
//   node sdk/scripts/gen-reference.mjs --check             exit 1 when anything is stale
//   node sdk/scripts/gen-reference.mjs --actions-from <nexus-service checkout>
//       refresh dispatch-actions.json from the service's action registry; an action
//       the service added is appended with a TODO to describe, one it removed is dropped.
//       The service lives in a separate repository, so its path is always an argument,
//       never a default.
//
//   Descriptor (preferred source of argument and result shapes): when the checkout holds
//   an `app-actions.json` at its root, or `--descriptor <file>` is passed, argument and
//   result fields are read from it instead of the hand-written strings. Format:
//
//     { "actions": [ {
//         "name": "displays.setBrightness",
//         "kind": "read" | "write",
//         "args":   [ { "name": "id", "type": "string", "required": true, "description": "..." } ],
//         "result": [ { "name": "brightness", "type": "integer", "description": "..." } ],
//         "notes": "optional free text"
//     } ] }
//
//   `args` and `result` are field lists (an empty list or absent `args` means none; a `result`
//   of null means the action can return null). They are stored as `argFields` and
//   `resultFields`; the guide renders them, and the hand-written `args` and `result` strings
//   stay as the fallback for an action the descriptor does not cover.

import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import * as SCHEMA from '../cli/schema.mjs';
import { buildCatalog } from './catalog.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const SDK_DIR = join(HERE, '..');
export const GUIDE_DIR = join(SDK_DIR, 'docs', 'guide');
const RUNTIME = join(SDK_DIR, 'runtime');
const CONTRACT = join(SDK_DIR, '..', 'src', 'sandbox', 'contract', 'elements.ts');
const ICONS = join(SDK_DIR, '..', 'src', 'sandbox', 'ui', 'icons.ts');
const SANDBOX = join(SDK_DIR, '..', 'src', 'sandbox');
export const CATALOG_JSON = join(SDK_DIR, 'docs', 'catalog.json');
export const RECIPES_DIR = join(GUIDE_DIR, 'recipes');

// Reading order of the guide. llms-full.md concatenates these in this order.
export const GUIDE_PAGES = [
  'index.md', 'authoring-paths.md', 'quick-start.md', 'manifest.md', 'capabilities.md',
  'components.md', 'hooks.md', 'dispatch-actions.md', 'sensors.md', 'canvas-renderers.md',
  'developer-mode.md', 'debugging.md', 'gotchas.md', 'examples.md', 'recipes.md', 'ai-authoring.md', 'publishing.md',
];

const read = (p) => readFileSync(p, 'utf8');
const squash = (s) => s.replace(/\s+/g, ' ').trim();
// The workspace bans em dashes, en dashes and middle dots, and source comments are
// free text, so generated prose is normalised rather than trusted.
const DASHES = new RegExp(`[${String.fromCharCode(0x2014, 0x2013)}]`, 'g');
const MIDDLE_DOT = new RegExp(String.fromCharCode(0xb7), 'g');
const clean = (s) => s.replace(DASHES, '-').replace(MIDDLE_DOT, ',');
const cell = (s) => clean(squash(s)).replace(/\|/g, '\\|');
const code = (s) => '`' + cell(s) + '`';

// ---- TypeScript helpers ---------------------------------------------------------------

function parse(path) {
  return ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest, true, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
}

// The first paragraph of the last /** */ block directly before a node, or ''.
function docOf(node, sf) {
  const ranges = ts.getLeadingCommentRanges(sf.text, node.getFullStart()) ?? [];
  const blocks = ranges.map((r) => sf.text.slice(r.pos, r.end)).filter((t) => t.startsWith('/**'));
  if (blocks.length === 0) return '';
  const body = blocks[blocks.length - 1]
    .replace(/^\/\*\*/, '').replace(/\*\/$/, '')
    .split('\n').map((l) => l.replace(/^\s*\*\s?/, '')).join('\n');
  return clean(squash(body.split(/\n\s*\n/)[0].replace(/\\`/g, '`')));
}

const isExported = (st) => !!st.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);

// ---- components -----------------------------------------------------------------------

const CATEGORIES = [
  ['Layout', ['Stack', 'Grid', 'Frame', 'Spacer', 'Divider', 'Scroll', 'Layer', 'Animate']],
  ['Content', ['Text', 'Icon', 'Image', 'Video', 'Sprite', 'Badge', 'Empty', 'Section', 'Card', 'YouTube', 'Avatar', 'Stat', 'InfoRows', 'Notice', 'InfoTip', 'SettingRow', 'StatusRow', 'Markdown']],
  ['Data visualization', ['Ring', 'Bar', 'Range', 'Gauge', 'Sparkline', 'Chart']],
  ['Input', ['Slider', 'Button', 'Stepper', 'Input', 'Toggle', 'Checkbox', 'Segmented', 'Select', 'ChipGroup', 'Tabs', 'Pager', 'Swatches', 'Color', 'Curve', 'CopyButton', 'Spinner', 'Manipulable', 'Calendar', 'Brush', 'DatePicker', 'EmojiPicker', 'TimezonePicker']],
  ['Composites hosted natively', ['Canvas', 'ClockFace', 'WorldClock', 'ViewHeader', 'MediaImport', 'MediaGrid', 'ConfirmDialog', 'PromptDialog', 'Collapsible', 'Tooltip', 'Popover']],
];

// One line per component. A component without a line fails generation, so adding a
// component to ui.tsx forces its documentation to be written.
const BLURBS = {
  Stack: 'Flexbox row or column. The basic layout container.',
  Grid: 'CSS grid container.',
  Frame: 'A box with a tone background, border, radius and optional cover image.',
  Spacer: 'Empty space. With `size` a fixed gap in pixels, without it flexible space that fills the remainder.',
  Divider: 'A horizontal rule.',
  Scroll: 'A scrollable container. Use it for any list longer than the tile.',
  Layer: 'A clipped, positioned stage. `Sprite` and `Manipulable` children place themselves freely and may overlap. `onPress` reports a layer-local `{ x, y }`. With `gestures`, drag, pinch and twist edit `Manipulable` children.',
  Text: 'One run of text. Pass `value` or children. Nest `Text` runs (and `Icon`s) inside one `Text` to mix weight, color and glyphs in a single wrapping line; each nested run is inline. `href` makes a link run. `tabular` keeps ticking digits from reflowing, `fit` scales one line to its box and `maxLines` clamps a wrapped run.',
  Icon: 'A glyph by lowercase name from the list under Icon names, or a weather glyph from a WMO code with `weatherCode`.',
  Image: 'An image from an `https:`, `data:` or `blob:` URL, or an app asset.',
  Video: 'A looping, muted, inline video from an `https:`, `data:` or `blob:` URL.',
  Sprite: 'One cell of a sprite atlas, placed inside a `Layer`. Ship the atlas once as a `data:` URL and animate by changing `frame`.',
  Badge: 'A small status pill. With `onPress` it is a button.',
  Empty: 'An empty-state block with a title, a hint and an icon, and an optional action button.',
  Section: 'A titled group of children.',
  Card: 'A surface with an optional title and subtitle. With `interactive` it is pressable.',
  YouTube: 'A YouTube embed player by video id, 16:9 and as wide as its parent.',
  Ring: 'A circular progress ring with a centered label. Children draw in the center as well.',
  Bar: 'A horizontal progress bar.',
  Range: 'A bar that shows a low-to-high span on a scale, for example a temperature range.',
  Gauge: 'A 270 degree arc meter.',
  Sparkline: 'A bare single-series polyline.',
  Chart: 'A multi-series line and area chart. Set `axes` (or a bar `mode`) for axes, a hover tooltip, a legend, thresholds, bands and bars.',
  Slider: 'A value slider. `onInput` fires continuously while dragging, `onChange` on release.',
  Button: 'A button. With `href` it also opens an `https:` link in the system browser on press.',
  Stepper: 'A numeric up and down control.',
  Input: 'A text input. Typing is local; read it through `onValueChange`. `value` only sets it programmatically.',
  Toggle: 'A boolean switch; `showLabel` draws its label beside it. Use it for every on and off setting.',
  Checkbox: 'A labelled tick box, for a choice inside a form or dialog. Use `Toggle` for a setting that applies at once.',
  Segmented: 'A row of icon and label pills, one active at a time.',
  Select: 'A dropdown of `{ value, label }` options.',
  ChipGroup: 'A row of selectable chips: one active at a time, or several with `multiple`.',
  Tabs: 'A tab strip for switching between views inside a tile. It scrolls with arrows when narrow. For a page header use `ViewHeader`.',
  Pager: 'Previous, "Page N of M" and Next. Renders nothing for a single page.',
  Swatches: 'A row of color swatches that picks a slot, for example one of a palette.',
  Avatar: 'A circular picture, or the name\'s initial when there is none.',
  Stat: 'A boxed value over a label. Put several in a `Grid`.',
  InfoRows: 'Label and value rows from a data array. `list` is a bordered list, `zebra` wraps long values.',
  Notice: 'An inline notice block with a level, a message, optional action buttons and an optional close button.',
  InfoTip: 'A small info glyph; its message shows on hover, focus or tap. Keep it to one sentence.',
  Color: 'The native HSV color picker with a hex field.',
  Curve: 'A draggable X and Y curve editor. Drag a point, double-click to add, right-click to remove.',
  CopyButton: 'A ghost icon button that copies `value` to the clipboard on press.',
  Spinner: 'A loading arc.',
  Manipulable: 'A child of a `Layer` with `gestures` that the user can drag, pinch and twist. Reports its normalized transform.',
  Canvas: 'A GPU canvas drawn by your own renderer module. See the Canvas renderers page.',
  ClockFace: 'The native clock designs.',
  WorldClock: 'The native day and night world map with a city list.',
  ViewHeader: 'The native page header: a title and a tab strip. Use it on a page surface.',
  MediaImport: 'Host-mediated file pick, crop and upload to a service route listed in `capabilities.mediaImport`. Desktop and LAN only.',
  MediaGrid: 'The media library grid the panel background picker uses.',
  ConfirmDialog: 'The native confirm dialog. `open` is controlled by the app.',
  Collapsible: 'A collapsible section header. Controlled: hold `open` and flip it from `onToggle`.',
  Tooltip: 'A hover and focus tooltip around one child.',
  PromptDialog: 'The native one-line text prompt. `open` is controlled by the app; set `error` to reject a confirm.',
  SettingRow: 'A settings row: label, description and state chip on the left, a child control on the right.',
  StatusRow: 'One list row for a monitored thing: name, status chip, reading and an optional switch.',
  Markdown: 'Markdown text drawn by the host: paragraphs, headings, lists, bold, italic, code and https links. No HTML, no images.',
  Calendar: 'A month grid with header arrows and a year view. Days are `YYYY-MM-DD` strings.',
  Brush: 'A strip to pan, resize and zoom a window of a time domain. Pairs with a `Chart` in axis mode.',
  Popover: 'A card shown beside a trigger while `open`, kept inside the tile. Two children: the trigger, then the content.',
  DatePicker: 'A date field with a month popup, kept inside the tile. Days are `YYYY-MM-DD` strings.',
  EmojiPicker: 'A grid of native emoji in categories, with optional search.',
  TimezonePicker: 'A searchable list of IANA time zones, with a system zone entry.',
  Animate: 'Plays an enter animation on its children, and an exit animation when `show` turns false.',
};

export function extractUi(runtimeDir = RUNTIME) {
  const sf = parse(join(runtimeDir, 'ui.tsx'));
  const interfaces = new Map();
  const exportedConsts = [];
  for (const st of sf.statements) {
    if (ts.isInterfaceDeclaration(st)) {
      interfaces.set(st.name.text, {
        name: st.name.text,
        doc: docOf(st, sf),
        extends: (st.heritageClauses ?? []).flatMap((h) => h.types.map((t) => t.expression.getText(sf))),
        exported: isExported(st),
        members: st.members.filter(ts.isPropertySignature).map((m) => ({
          name: m.name.getText(sf),
          optional: !!m.questionToken,
          type: squash(m.type ? m.type.getText(sf) : 'unknown'),
          doc: docOf(m, sf),
        })),
      });
    } else if (ts.isVariableStatement(st) && isExported(st)) {
      for (const d of st.declarationList.declarations) {
        const text = d.initializer ? d.initializer.getText(sf) : '';
        const props = /<(\w+Props)>/.exec(text)?.[1];
        const tag = /'(ui-[a-z]+)'/.exec(text)?.[1];
        if (props && tag) exportedConsts.push({ name: d.name.getText(sf), props, tag, init: text });
      }
    }
  }
  const membersOf = (name, seen = new Set()) => {
    const i = interfaces.get(name);
    if (!i || seen.has(name)) return [];
    seen.add(name);
    const inherited = i.extends.flatMap((e) => membersOf(e, seen));
    return [...i.members, ...inherited.filter((m) => !i.members.some((o) => o.name === m.name))];
  };
  const components = exportedConsts.map((c) => ({ ...c, members: membersOf(c.props) }));
  const used = new Set(components.map((c) => c.props));
  const types = [...interfaces.values()].filter((i) => i.exported && !used.has(i.name) && i.members.length > 0);
  return { components, types };
}

export function tones() {
  const sf = parse(CONTRACT);
  let out = [];
  sf.forEachChild((n) => {
    if (!ts.isVariableStatement(n)) return;
    for (const d of n.declarationList.declarations) {
      if (d.name.getText(sf) !== 'UI_TONES') continue;
      const arr = ts.isAsExpression(d.initializer) ? d.initializer.expression : d.initializer;
      out = arr.elements.map((e) => e.text);
    }
  });
  return out;
}

// Non-exported `type X = ...` aliases in ui.tsx that component props refer to.
export function typeAliases() {
  const sf = parse(join(RUNTIME, 'ui.tsx'));
  return sf.statements.filter(ts.isTypeAliasDeclaration).map((t) => ({ name: t.name.text, type: squash(t.type.getText(sf)) }));
}

function propTable(members) {
  const rows = members.map((m) => `| ${code(m.name)} | ${code(m.type)} | ${m.optional ? 'no' : 'yes'} | ${cell(m.doc)} |`);
  return ['| Prop | Type | Required | Notes |', '| --- | --- | --- | --- |', ...rows].join('\n');
}

const categoryOf = (name) => CATEGORIES.find(([, names]) => names.includes(name))?.[0];

function assertDocumented(components) {
  const byName = new Map(components.map((c) => [c.name, c]));
  const categorized = new Set(CATEGORIES.flatMap(([, names]) => names));
  const undocumented = components.filter((c) => !categorized.has(c.name) || !BLURBS[c.name]).map((c) => c.name);
  if (undocumented.length) {
    throw new Error(`ui.tsx exports components the guide does not describe yet. Add them to CATEGORIES and BLURBS in sdk/scripts/gen-reference.mjs: ${undocumented.join(', ')}`);
  }
  const gone = [...categorized].filter((n) => !byName.has(n));
  if (gone.length) throw new Error(`gen-reference CATEGORIES names components ui.tsx no longer exports: ${gone.join(', ')}`);
}

function genComponents() {
  const { components, types } = extractUi();
  assertDocumented(components);
  const byName = new Map(components.map((c) => [c.name, c]));

  const out = [`Tone tokens (the \`tone\` prop): ${tones().map((t) => '`' + t + '`').join(', ')}. Every \`tone\` prop except \`Button\`'s also accepts a raw \`#rgb\` or \`#rrggbb\` colour such as \`#ff8800\` (typed \`UiColor\`); the host ignores any other string, so a named color or \`rgb()\` does nothing. Text inside a \`Frame\` with a raw color that names no tone of its own switches to black or white, whichever reads better on it. \`Button\` takes the tokens only.`, ''];
  const aliases = typeAliases();
  if (aliases.length) out.push(`Shared prop types: ${aliases.map((a) => `\`${a.name}\` = ${code(a.type)}`).join('; ')}.`, '');
  for (const [cat, names] of CATEGORIES) {
    out.push(`### ${cat}`, '');
    for (const name of names) {
      const c = byName.get(name);
      out.push(`#### \`${name}\``, '', `${BLURBS[name]} Host element: \`${c.tag}\`.`, '');
      out.push(c.members.length ? propTable(c.members) : 'Takes no props.', '');
    }
  }
  out.push('### Supporting types', '');
  for (const t of types) {
    out.push(`#### \`${t.name}\``, '');
    if (t.doc) out.push(t.doc, '');
    out.push(propTable(t.members), '');
  }
  return out.join('\n').trimEnd();
}

// ---- hooks ----------------------------------------------------------------------------

const REQUIRES = {
  useSensor: '`sensors.read`', useSensors: '`sensors.read`', useFetch: '`net.fetch`', request: '`net.fetch`',
  useDispatch: '`dispatch`', useHostAction: '`dispatch`', useTopic: '`dispatch`', useAppData: '`appData`',
  useAudio: '`audio`', track: '`telemetry`',
};

export function extractHooks(runtimeDir = RUNTIME) {
  const barrel = parse(join(runtimeDir, 'sdk.ts'));
  const names = [];
  for (const st of barrel.statements) {
    if (ts.isExportDeclaration(st) && !st.isTypeOnly && st.exportClause && ts.isNamedExports(st.exportClause)) {
      for (const e of st.exportClause.elements) if (!e.isTypeOnly) names.push(e.name.text);
    }
  }
  const found = new Map();
  for (const file of ['mount.tsx', 'hooks.tsx', 'format.ts']) {
    const sf = parse(join(runtimeDir, file));
    for (const st of sf.statements) {
      if (!ts.isFunctionDeclaration(st) || !st.name || !isExported(st)) continue;
      const tp = st.typeParameters ? `<${st.typeParameters.map((t) => t.getText(sf)).join(', ')}>` : '';
      const params = st.parameters.map((p) => squash(p.getText(sf))).join(', ');
      const ret = st.type ? squash(st.type.getText(sf)) : '';
      found.set(st.name.text, { name: st.name.text, sig: `${st.name.text}${tp}(${params})${ret ? `: ${ret}` : ''}`, doc: docOf(st, sf) });
    }
  }
  const missing = names.filter((n) => !found.has(n));
  if (missing.length) throw new Error(`sdk.ts exports names with no function declaration the generator can read: ${missing.join(', ')}`);
  return names.map((n) => found.get(n));
}

// Glyph names `Icon` (and every `icon` prop) accepts: the keys of ICON_TABLE in the host.
export function iconNames() {
  const sf = parse(ICONS);
  let names = [];
  sf.forEachChild((n) => {
    if (!ts.isVariableStatement(n)) return;
    for (const d of n.declarationList.declarations) {
      if (d.name.getText(sf) !== 'ICON_TABLE' || !d.initializer || !ts.isObjectLiteralExpression(d.initializer)) continue;
      names = d.initializer.properties.filter(ts.isPropertyAssignment).map((p) => (ts.isStringLiteral(p.name) ? p.name.text : p.name.getText(sf)));
    }
  });
  if (!names.length) throw new Error('could not read ICON_TABLE from src/sandbox/ui/icons.ts');
  return names.sort();
}

function genIconNames() {
  const names = iconNames();
  return `${names.length} names: ${list(names)}.`;
}

function genHooks() {
  const rows = extractHooks().map((f) => `| ${code(f.sig)} | ${REQUIRES[f.name] ?? ''} | ${cell(f.doc)} |`);
  return ['| Signature | Needs capability | Description |', '| --- | --- | --- |', ...rows].join('\n');
}

// ---- manifest, capabilities, surfaces, sizes ------------------------------------------

function genManifestFields() {
  const rows = SCHEMA.MANIFEST_FIELDS.map((f) => `| ${code(f.name)} | ${code(f.type)} | ${f.required ? 'yes' : 'no'} | ${cell(f.description)} |`);
  return ['| Field | Type | Required | Meaning |', '| --- | --- | --- | --- |', ...rows].join('\n');
}

const list = (xs) => xs.map((s) => '`' + s + '`').join(', ');

function genSurfacesSizes() {
  return [
    `Surfaces (\`surfaces\`): ${list(SCHEMA.KNOWN_SURFACES)}. \`kraken\` is the retired name of \`lcd-round\`. The legacy value ${list(SCHEMA.LEGACY_SURFACES)} is accepted and restricts nothing. An unknown surface is a validation warning.`,
    '',
    `Sizes (\`sizes\`, \`default_size\`, \`grid_sizes\`), written \`<columns>x<rows>\` in grid cells: ${list(SCHEMA.KNOWN_SIZES)}. An unknown size is a validation error.`,
    '',
    `Setting types (\`settings[].type\`): ${list(SCHEMA.SETTING_TYPES)}.`,
  ].join('\n');
}

function genCapabilities() {
  const rows = SCHEMA.CAPABILITY_FIELDS.map((f) => `| ${code(f.key)} | ${code(f.type)} | ${cell(f.description)} |`);
  return ['| Key | Type | Grants |', '| --- | --- | --- |', ...rows].join('\n');
}

// ---- dispatch actions -----------------------------------------------------------------

export const ACTIONS_JSON = join(GUIDE_DIR, 'dispatch-actions.json');

function genActions() {
  const actions = JSON.parse(read(ACTIONS_JSON));
  const esc = (s) => clean(s).replace(/\|/g, '\\|');
  const fields = (list) => `{ ${list.map((f) => `${f.name}${f.required === false ? '?' : ''}: ${f.type}`).join(', ')} }`;
  const argsText = (a) => (a.argFields ? (a.argFields.length ? '`' + fields(a.argFields) + '`' : 'none') : a.args);
  const resultText = (a) => (a.resultFields ? '`' + fields(a.resultFields) + '`' : a.result);
  const rows = actions.map((a) => `| \`${a.name}\` | ${a.kind} | ${esc(argsText(a))} | ${esc(resultText(a))} | ${esc(a.notes)} |`);
  return [`${actions.length} actions exist.`, '', '| Action | Kind | Arguments | Result | Notes |', '| --- | --- | --- | --- | --- |', ...rows].join('\n');
}

// ---- examples -------------------------------------------------------------------------

export function listExamples() {
  const dir = join(GUIDE_DIR, 'examples');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((n) => statSync(join(dir, n)).isDirectory()).sort();
}

const LANG = { '.json': 'json', '.tsx': 'tsx', '.ts': 'ts', '.mjs': 'js', '.md': 'md', '.svg': 'xml' };

function exampleFiles(dir, base = dir) {
  const out = [];
  for (const n of readdirSync(dir).sort()) {
    if (n === 'node_modules' || n.startsWith('.')) continue;
    const p = join(dir, n);
    if (statSync(p).isDirectory()) out.push(...exampleFiles(p, base));
    else out.push(relative(base, p));
  }
  return out;
}

function genExample(name, root = join(GUIDE_DIR, 'examples'), skip = []) {
  const dir = join(root, name);
  const parts = [];
  // The icon is boilerplate; the guide shows the code and the manifest.
  for (const f of exampleFiles(dir).filter((x) => !x.startsWith('assets/') && !skip.includes(x))) {
    const ext = f.slice(f.lastIndexOf('.'));
    parts.push(`File \`${f}\`:`, '', '```' + (LANG[ext] ?? ''), read(join(dir, f)).trimEnd(), '```', '');
  }
  return parts.join('\n').trimEnd();
}

// ---- recipes --------------------------------------------------------------------------

export function listRecipes() {
  if (!existsSync(RECIPES_DIR)) return [];
  return readdirSync(RECIPES_DIR).filter((n) => statSync(join(RECIPES_DIR, n)).isDirectory()).sort();
}

function recipeInfo(name) {
  const dir = join(RECIPES_DIR, name);
  const manifest = JSON.parse(read(join(dir, 'manifest.json')));
  const readme = join(dir, 'README.md');
  if (!existsSync(readme)) throw new Error(`recipe ${name} has no README.md (one paragraph on when to use it)`);
  const whenToUse = clean(squash(read(readme)));
  return {
    name,
    title: manifest.name,
    repoPath: relative(join(SDK_DIR, '..'), dir),
    packagePath: `recipes/${name}`,
    authoringPath: existsSync(join(dir, 'index.tsx')) ? 'A' : 'B',
    whenToUse,
    files: exampleFiles(dir).filter((f) => f !== 'README.md' && !f.startsWith('assets/')),
  };
}

function genRecipes() {
  const out = [];
  for (const name of listRecipes()) {
    const r = recipeInfo(name);
    out.push(`## ${name}`, '', `${r.title}. Path ${r.authoringPath}. ${r.whenToUse}`, '', genExample(name, RECIPES_DIR, ['README.md']), '');
  }
  return out.join('\n').trimEnd();
}

function genRecipeTable() {
  const rows = listRecipes().map((n) => {
    const r = recipeInfo(n);
    return `| \`${n}\` | ${r.authoringPath} | ${cell(r.whenToUse)} |`;
  });
  return ['| Recipe | Path | Use it when |', '| --- | --- | --- |', ...rows].join('\n');
}

// ---- catalog -------------------------------------------------------------------------

function genCatalog() {
  const { components, types } = extractUi();
  assertDocumented(components);
  const requires = Object.fromEntries(Object.entries(REQUIRES).map(([k, v]) => [k, v.replace(/`/g, '')]));
  const catalog = buildCatalog({
    components, interfaces: types, aliases: typeAliases(), tones: tones(), hooks: extractHooks(), requires,
    blurbs: BLURBS, categoryOf, icons: iconNames(), actions: JSON.parse(read(ACTIONS_JSON)),
    sdkVersion: sdkVersion(), protocol: /SDK_PROTOCOL_VERSION\s*=\s*(\d+)/.exec(read(CONTRACT))?.[1] ?? '?',
    paths: { hostHelpers: join(SANDBOX, 'ui', 'hostHelpers.ts'), contract: CONTRACT, topics: join(SANDBOX, 'appTopics.ts'), sensorFlatten: join(SANDBOX, 'sensorFlatten.ts'), baseline: join(HERE, 'baseline.json') },
    recipes: listRecipes().map(recipeInfo), clean,
  });
  return JSON.stringify(catalog, null, 2) + '\n';
}

// ---- banner ---------------------------------------------------------------------------

export function sdkVersion() {
  return JSON.parse(read(join(SDK_DIR, 'publish', 'package.json'))).version;
}

function genBanner() {
  const protocol = /SDK_PROTOCOL_VERSION\s*=\s*(\d+)/.exec(read(CONTRACT))?.[1] ?? '?';
  const v = sdkVersion();
  const preview = v.startsWith('0.') ? 'preview, ' : '';
  return `> **Work in progress.** This guide matches SDK \`@hello-nexus/sdk\` ${v} (${preview}SDK protocol ${protocol}). Sections marked "coming in Nexus" describe planned behavior that has not shipped yet.`;
}

// ---- assembly -------------------------------------------------------------------------

function sections() {
  const s = {
    banner: genBanner(),
    'manifest-fields': genManifestFields(),
    'surfaces-sizes': genSurfacesSizes(),
    'capability-fields': genCapabilities(),
    components: genComponents(),
    'icon-names': genIconNames(),
    hooks: genHooks(),
    actions: genActions(),
    'react-exports': `\`react\`: ${list(SCHEMA.REACT_EXPORTS)}.\n\n\`react/jsx-runtime\`: ${list(SCHEMA.JSX_EXPORTS)}.`,
  };
  s.recipes = genRecipes();
  s['recipe-table'] = genRecipeTable();
  for (const n of listExamples()) s[`example-${n}`] = genExample(n);
  return s;
}

const MARKER = /<!-- gen:([\w-]+) -->\n[\s\S]*?<!-- \/gen:\1 -->/g;

function fill(text, secs, file, used) {
  return text.replace(MARKER, (_m, name) => {
    if (!(name in secs)) throw new Error(`${file}: unknown generated section "${name}"`);
    used.add(name);
    return `<!-- gen:${name} -->\n${secs[name]}\n<!-- /gen:${name} -->`;
  });
}

/** The guide as it should be on disk: a Map of absolute path to content. */
export function generate() {
  const secs = sections();
  const out = new Map();
  const used = new Set();
  const pages = [];
  for (const page of GUIDE_PAGES) {
    const path = join(GUIDE_DIR, page);
    if (!existsSync(path)) throw new Error(`guide page missing: sdk/docs/guide/${page}`);
    const filled = fill(read(path), secs, page, used);
    out.set(path, filled);
    pages.push(filled.trimEnd());
  }
  const unused = Object.keys(secs).filter((n) => !used.has(n));
  if (unused.length) throw new Error(`generated sections not placed in any guide page: ${unused.join(', ')}. Add a <!-- gen:NAME --> block for each.`);
  const header = `# Nexus app developer guide (full text)\n\n${genBanner()}\n\nThis is the whole guide in one page, generated from sdk/docs/guide by sdk/scripts/gen-reference.mjs. Pages are separated by horizontal rules. The machine-readable catalog of every component, prop, icon, hook, dispatch action, topic and manifest field is sdk/docs/catalog.json (\`@hello-nexus/sdk/catalog.json\` in the npm package); read it instead of guessing names.`;
  out.set(CATALOG_JSON, genCatalog());
  out.set(join(GUIDE_DIR, 'llms-full.md'), `${header}\n\n---\n\n${pages.join('\n\n---\n\n')}\n`);
  return out;
}

/** Repo-relative paths whose on-disk content differs from what generate() produces. */
export function staleFiles() {
  const stale = [];
  for (const [path, content] of generate()) {
    if (!existsSync(path) || read(path) !== content) stale.push(relative(join(SDK_DIR, '..'), path));
  }
  return stale;
}

// ---- refreshing the action list from a service checkout -------------------------------

export function refreshActions(servicePath, jsonPath = ACTIONS_JSON, descriptorPath = join(servicePath, 'app-actions.json')) {
  const dir = join(servicePath, 'src', 'Widgets', 'AppActions');
  if (!existsSync(dir)) throw new Error(`${dir} does not exist; pass the root of a nexus-service checkout`);
  const names = new Set();
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.cs'))) {
    for (const m of read(join(dir, f)).matchAll(/registry\.Register\("([\w.]+)"/g)) names.add(m[1]);
  }
  const current = JSON.parse(read(jsonPath));
  const kept = current.filter((a) => a.origin === 'host' || names.has(a.name));
  const dropped = current.filter((a) => !kept.includes(a)).map((a) => a.name);
  const have = new Set(current.map((a) => a.name));
  let desc = null;
  if (existsSync(descriptorPath)) {
    desc = new Map(JSON.parse(read(descriptorPath)).actions.map((d) => [d.name, d]));
    for (const n of desc.keys()) names.add(n);
  }
  const added = [...names].filter((n) => !have.has(n)).sort();
  for (const n of added) {
    kept.push({ name: n, kind: 'read', origin: 'service', args: 'TODO', result: 'TODO', notes: 'TODO: describe this action from its handler.' });
  }
  if (desc) {
    for (const a of kept) {
      const d = desc.get(a.name);
      if (!d) continue;
      a.kind = d.kind ?? a.kind;
      a.argFields = d.args ?? [];
      if (d.result) a.resultFields = d.result; else delete a.resultFields;
      if (d.notes) a.notes = d.notes;
      // A brand-new action has no hand-written text; the fields are its only description.
      if (a.args === 'TODO') a.args = a.argFields.length ? 'see fields' : 'none';
      if (a.result === 'TODO') a.result = a.resultFields ? 'see fields' : 'null';
      if (a.notes.startsWith('TODO')) a.notes = '';
    }
  }
  writeFileSync(jsonPath, JSON.stringify(kept, null, 2) + '\n');
  return { added, dropped, total: kept.length, descriptor: !!desc };
}

// ---- CLI ------------------------------------------------------------------------------

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const ai = args.indexOf('--actions-from');
  if (ai >= 0) {
    if (!args[ai + 1]) { console.error('usage: gen-reference.mjs --actions-from <nexus-service checkout>'); process.exit(1); }
    const di = args.indexOf('--descriptor');
    const r = refreshActions(args[ai + 1], ACTIONS_JSON, di >= 0 ? args[di + 1] : undefined);
    console.log(`dispatch-actions.json: ${r.total} actions, added [${r.added.join(', ')}], dropped [${r.dropped.join(', ')}]`);
  }
  if (args.includes('--check')) {
    const stale = staleFiles();
    if (stale.length) { console.error(`stale guide files (run node sdk/scripts/gen-reference.mjs):\n  ${stale.join('\n  ')}`); process.exit(1); }
    console.log('guide is up to date');
  } else {
    for (const [path, content] of generate()) writeFileSync(path, content);
    console.log(`wrote ${GUIDE_PAGES.length} guide pages and llms-full.md`);
  }
}
