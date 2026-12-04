// @vitest-environment node
// The author-facing prop types (sdk/runtime/ui.tsx) and the host contract
// (contract/elements.ts) are two hand-written lists. This keeps them in step:
// an author prop the host would never receive, or a host property no author can
// set, is a silent no-op for whoever writes the app.

import { describe, it, expect } from 'vitest';
// @ts-expect-error the generator is plain ESM with no type declarations
import * as gen from '../../../sdk/scripts/gen-reference.mjs';
import { UI_ELEMENTS, type UiElementName } from '../contract/elements';

interface Member { name: string }
interface Component { name: string; tag: string; members: Member[] }
const components = (gen.extractUi() as { components: Component[] }).components;
const spec = (tag: string) => UI_ELEMENTS[tag as UiElementName] as { properties: readonly string[]; events?: readonly string[] };
const isHandler = (n: string) => /^on[A-Z]/.test(n);
// Author props the component turns into child elements, so the host never receives them as properties.
const CHILD_PROPS: Record<string, string[]> = { Popover: ['trigger'] };

describe('author props and host contract', () => {
  it('every author component names an element the contract declares', () => {
    for (const c of components) expect(UI_ELEMENTS, c.name).toHaveProperty([c.tag]);
  });

  it('every non-handler author prop is a property the host receives', () => {
    const bad: string[] = [];
    for (const c of components) {
      for (const m of c.members) {
        if (isHandler(m.name) || m.name === 'children' || CHILD_PROPS[c.name]?.includes(m.name)) continue;
        if (!spec(c.tag).properties.includes(m.name)) bad.push(`${c.name}.${m.name}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('every contract property is settable by an author', () => {
    const bad: string[] = [];
    for (const c of components) {
      const have = new Set(c.members.map((m) => m.name));
      for (const p of spec(c.tag).properties) if (!have.has(p)) bad.push(`${c.name}.${p}`);
    }
    expect(bad).toEqual([]);
  });

  it('every contract event has an author handler', () => {
    const bad: string[] = [];
    for (const c of components) {
      const handlers = c.members.filter((m) => isHandler(m.name)).length;
      const events = spec(c.tag).events?.length ?? 0;
      if (handlers < events) bad.push(`${c.name}: ${handlers} handlers for ${events} events`);
    }
    expect(bad).toEqual([]);
  });

  it('exposes the Batch 1 elements to authors', () => {
    const names = new Set(components.map((c) => c.name));
    for (const n of ['Checkbox', 'Avatar', 'Stat', 'InfoRows', 'Pager', 'Swatches', 'InfoTip', 'Notice', 'Tabs']) expect(names.has(n), n).toBe(true);
  });

  it('exposes the Batch 2 elements to authors', () => {
    const names = new Set(components.map((c) => c.name));
    for (const n of ['SettingRow', 'StatusRow', 'Calendar', 'Brush', 'PromptDialog', 'Markdown', 'Animate']) expect(names.has(n), n).toBe(true);
  });
});
