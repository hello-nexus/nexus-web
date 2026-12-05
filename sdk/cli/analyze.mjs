// The static source check `nexus-app validate` runs, kept free of node built-ins so the Wingman render page can run the
// same code in the browser (it is handed the TypeScript module and the catalog, and reads no file).

import * as SCHEMA from './schema.mjs';
import { closest, q, oneOf, PROP_ALIASES, NO_STYLE, NO_STYLE_FIX, DOM_TO_SDK, checkSpec } from './contractText.mjs';

// ---- small helpers ----------------------------------------------------------------------

// Mirrors the store's compareVersions (nexus-api): a prerelease precedes its release and prereleases compare as ASCII.
export function parseVersion(v) {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/.exec(String(v));
  return m ? [Number(m[1]), Number(m[2]), Number(m[3]), m[4] ?? ''] : null;
}
export const cmpVersion = (a, b) => {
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

// Ids under `local.` can only be side-loaded or Wingman apps, which the service blocks from Nexus cloud hosts; any other id may be a first-party app.
export const cloudSeverity = (id) => (typeof id === 'string' && id.startsWith('local.') ? 'error' : 'warning');
export const cloudMessage = (what, sev) => (sev === 'error' ? `${what} is a Nexus cloud host; a local or Wingman app is blocked from it` : `${what} is a Nexus cloud host; only first-party Marketplace apps may reach it, and the service blocks every other app`);
export const CLOUD_FIX = 'remove it, and use a third-party API with the user\'s own token in a `string` setting, unless this is a first-party app';


// ---- the report -------------------------------------------------------------------------

export class Report {
  constructor() { this.items = []; }
  add(severity, code, message, fix, loc) {
    this.items.push({ severity, code, message, ...(fix ? { fix } : {}), ...(loc ?? {}) });
  }
  error(code, message, fix, loc) { this.add('error', code, message, fix, loc); }
  warn(code, message, fix, loc) { this.add('warning', code, message, fix, loc); }
}

export function grantFor(sensorId) {
  const fam = sensorId.split('.')[0];
  return fam && !fam.includes('*') ? `${fam}.*` : sensorId;
}

// ---- source -----------------------------------------------------------------------------

const RUNTIME_NS = { UI: 'ui', SDK: 'sdk', React: 'react', JsxRuntime: 'jsx' };

export function walk(ts, node, fn) {
  fn(node);
  ts.forEachChild(node, (c) => walk(ts, c, fn));
}

export function analyze({ ts, catalog, manifest, r, files, pathB, renderer }) {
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
    // A property key as written: a name, a string literal, or a computed string literal; undefined for any other computed key.
    const propKey = (name) => {
      if (ts.isComputedPropertyName(name)) {
        const e = unwrap(name.expression);
        return e && (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) ? e.text : undefined;
      }
      return name.getText(sf).replace(/^['"]|['"]$/g, '');
    };
    const specEnv = { tones, icons, iconList: catalog.icons };
    const specHost = {
      emit: (code, message, fix, node) => err(code, message, fix, node),
      limits: (spec, lit, label) => {
        const node = lit.node;
        if (spec.limits && lit.t === 'number') {
          const { min, max } = spec.limits;
          if ((min !== undefined && lit.v < min) || (max !== undefined && lit.v > max)) {
            warn('limit-exceeded', `${label} ${lit.v} is outside the documented limit ${min ?? ''} to ${max ?? ''}; the host clamps it`, `use a value between ${min ?? '-inf'} and ${max ?? 'inf'}`, node);
          }
        }
        if (spec.limits?.maxLength !== undefined && lit.t === 'string' && lit.v.length > spec.limits.maxLength) {
          warn('limit-exceeded', `${label} is ${lit.v.length} characters; the host keeps ${spec.limits.maxLength}`, `shorten it to ${spec.limits.maxLength} characters or fewer`, node);
        }
        if (lit.t === 'array' && spec.kind === 'array' && spec.limits?.maxItems !== undefined && lit.node.elements.length > spec.limits.maxItems) {
          warn('limit-exceeded', `${label} has ${lit.node.elements.length} entries; the host keeps the first ${spec.limits.maxItems}`, `pass at most ${spec.limits.maxItems} entries`, node);
        }
      },
      elements: (lit) => lit.node.elements.map((el) => (ts.isSpreadElement(el) ? undefined : literalOf(el))),
      entries: (lit) => lit.node.properties.flatMap((p) => {
        if (ts.isPropertyAssignment(p)) return [{ key: propKey(p.name), lit: literalOf(p.initializer), node: p.name }];
        if (ts.isShorthandPropertyAssignment(p)) return [{ key: p.name.text, lit: undefined, node: p.name }];
        return [];
      }),
      opaque: (lit) => lit.node.properties.some((p) => ts.isSpreadAssignment(p) || ((ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p)) && propKey(p.name) === undefined)),
    };
    const checkValue = (spec, valueNode, label) => checkSpec(specEnv, spec, literalOf(valueNode), label, specHost);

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

export function cloudHost(text) {
  const m = /(?:^|[^a-z0-9.-])((?:[a-z0-9-]+\.)*(?:hellonexus\.com))(?![a-z0-9-])/i.exec(text);
  return m && SCHEMA.FORBIDDEN_HOST_SUFFIXES.some((s) => m[1].toLowerCase() === s || m[1].toLowerCase().endsWith('.' + s)) ? m[1] : null;
}

/** The diagnostics for one hand-written widget source (`widget.mjs`), with no file read: `manifest` is `{ id, capabilities, settings }`. */
export function validateSource({ ts, catalog, manifest, text, file = 'widget.mjs' }) {
  const r = new Report();
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  analyze({ ts, catalog, manifest, r, files: [{ path: file, rel: file, sf }], pathB: true, renderer: [] });
  return r.items;
}
