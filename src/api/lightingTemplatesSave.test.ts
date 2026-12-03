import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchAnimateDefaults, saveAnimateTemplates, type AnimateEffectTemplateBundle } from './lighting';
import { setActiveTransport } from './service';
import { BASE_DEFAULTS, type EffectTemplateBundle } from '../types/lighting';
import { mergeTemplates } from '../types/lightingTemplates';
import { captureParts, diffParts, mergeTemplateKeys, type LookSources } from '../panel/widgets/lighting/page/lookHistory';

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as Response;

const bundle = (extra: Record<string, number>): EffectTemplateBundle => ({
  selected: 0,
  slots: [0, 1, 2, 3].map(() => ({ ...BASE_DEFAULTS, params: { ...extra } })),
});

// watercolor's default blob count is outside the range the service allows, so the service clamps it on save.
const DEFAULTS: Record<string, AnimateEffectTemplateBundle> = {
  breathing: bundle({}),
  watercolor: bundle({ u_blobs: 10 }),
};

/** A service that keeps exactly what it is POSTed, clamping blobs like the real sanitizer and dropping slots equal to the defaults. */
function mockService() {
  const store = { templates: {} as Record<string, { selected: number; slots: ({ params: Record<string, number> } | null)[] }> };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (String(url).includes('/lighting/animate/defaults')) return ok(DEFAULTS);
    if (String(url).includes('/lighting/animate/templates')) {
      const body = JSON.parse(init?.body as string) as { templates: typeof store.templates };
      const next: typeof store.templates = {};
      for (const [key, b] of Object.entries(body.templates)) {
        const slots = b.slots.map(s => {
          if (!s) return null;
          const params = { ...s.params };
          if ('u_blobs' in params) params.u_blobs = Math.min(params.u_blobs, 6);
          const def = DEFAULTS[key]?.slots[0];
          return JSON.stringify(params) === JSON.stringify(def?.params) && s.speed === def?.speed ? null : { ...s, params };
        });
        if (slots.some(s => s !== null) || b.selected !== 0) next[key] = { selected: b.selected, slots } as never;
      }
      store.templates = next;
      return ok({ error: false, msg: 'Ok' });
    }
    return ok({});
  }));
  return store;
}

const full = (): Record<string, EffectTemplateBundle> => ({
  breathing: mergeTemplates('breathing', undefined, DEFAULTS),
  watercolor: mergeTemplates('watercolor', undefined, DEFAULTS),
});

const sources = (templates: Record<string, EffectTemplateBundle>): LookSources => ({
  running: { mode: 'animate', activeEffect: 'breathing', globalColor: '', reversed: false },
  templates,
  templatesLoaded: true,
  pins: {},
  pinsLoaded: true,
  stacks: [],
  stacksLoaded: true,
  screenPP: {} as never,
  mediaPP: {} as never,
  brightness: null,
  tuningOf: () => null,
  nameOf: () => null,
});

beforeEach(() => {
  localStorage.setItem('nexus_token', 'test-token');
  setActiveTransport('lan');
});
afterEach(() => {
  vi.unstubAllGlobals();
  setActiveTransport(null);
});

describe('saving templates after an edit and its undo', () => {
  it('writes only the edited effect, and the undo removes it again', async () => {
    const store = mockService();
    await fetchAnimateDefaults();

    const before = full();
    const edited = { ...before, breathing: { ...before.breathing, slots: before.breathing.slots.map((s, i) => (i === 0 ? { ...s, speed: 60 } : s)) } };

    await saveAnimateTemplates(edited);
    expect(Object.keys(store.templates)).toEqual(['breathing']);

    // Undo: the entry captured only breathing, and the restore merges only that key.
    const entry = captureParts({ templateKeys: ['breathing'] }, sources(before));
    const current = captureParts({ templateKeys: ['breathing'] }, sources(edited));
    const diff = diffParts(current, entry);
    expect(diff.templateKeys).toEqual(['breathing']);
    await saveAnimateTemplates(mergeTemplateKeys(edited, entry.templates ?? {}, diff.templateKeys));
    expect(store.templates).toEqual({});
  });

  it('keeps another effect the user customized when one key is restored', async () => {
    const store = mockService();
    await fetchAnimateDefaults();
    const before = full();
    const custom = { ...before.watercolor, slots: before.watercolor.slots.map((s, i) => (i === 1 ? { ...s, speed: 70, params: { u_blobs: 4 } } : s)) };
    const edited = { ...before, watercolor: custom, breathing: { ...before.breathing, selected: 2 } };
    await saveAnimateTemplates(edited);
    expect(Object.keys(store.templates).sort()).toEqual(['breathing', 'watercolor']);

    await saveAnimateTemplates(mergeTemplateKeys(edited, { breathing: before.breathing }, ['breathing']));
    expect(Object.keys(store.templates)).toEqual(['watercolor']);
  });

  it('persists nothing for a dict that matches the defaults, though the service would clamp them', async () => {
    const store = mockService();
    await fetchAnimateDefaults();
    await saveAnimateTemplates(full());
    expect(store.templates).toEqual({});
  });
});
