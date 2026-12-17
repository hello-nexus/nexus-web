import { describe, expect, it, vi } from 'vitest';
import { customEffectDef, customEffectId, customEffectKey, isCustomEffectKey, reportCustomEffectPreviewError, type CustomEffectEntry } from './customEffects';
import { postService } from './service';

vi.mock('./service', async (orig) => ({ ...(await orig<typeof import('./service')>()), postService: vi.fn(() => Promise.resolve(null)) }));

const t = (key: string) => key.split('.').pop()!;

const entry = (recipe: unknown): CustomEffectEntry => ({
  id: 'fx1', name: 'Mine', recipe: typeof recipe === 'string' ? recipe : JSON.stringify(recipe), updatedAt: 1, audio: true,
});

describe('custom effect keys', () => {
  it('round-trips an id through the key', () => {
    expect(customEffectKey('fx1')).toBe('custom:fx1');
    expect(customEffectId('custom:fx1')).toBe('fx1');
    expect(isCustomEffectKey('custom:fx1')).toBe(true);
    expect(isCustomEffectKey('plasma')).toBe(false);
    expect(isCustomEffectKey(null)).toBe(false);
  });
});

describe('customEffectDef', () => {
  it('turns pinned knobs into params named like the studio compiler uniforms', () => {
    const def = customEffectDef(entry({
      blocks: [{ uid: 'babc1', type: 'wipe' }, { uid: 'bdef2', type: 'colors' }],
      knobs: [{ uid: 'babc1', key: 'speed' }, { uid: 'babc1', key: 'softness' }],
    }), t);
    expect(def.key).toBe('custom:fx1');
    expect(def.audio).toBe(true);
    expect(def.params).toEqual([
      { name: 'u_babc1_speed', label: 'wipe - speed' },
      { name: 'u_babc1_softness', label: 'wipe - softness' },
    ]);
  });

  it('names each sensor-driven param after the shader uniform that carries it', () => {
    const def = customEffectDef(entry({
      blocks: [
        { uid: 'bar1', type: 'fillbar', mods: { level: { source: 'sensor' }, softness: { source: 'sine' } } },
        { uid: 'BAD UID', type: 'fillbar', mods: { level: { source: 'sensor' } } },
      ],
    }), t);
    expect(def.sensors).toEqual([{ name: 'u_bar1_level_s', label: 'fillbar - level' }]);
    expect(customEffectDef(entry({ blocks: [{ uid: 'a1', type: 'rings' }] }), t).sensors).toEqual([]);
  });

  it('drops knobs for removed blocks or unsafe names, and survives an unreadable recipe', () => {
    const def = customEffectDef(entry({
      blocks: [{ uid: 'babc1', type: 'rings' }],
      knobs: [{ uid: 'gone', key: 'speed' }, { uid: 'babc1', key: 'x;y' }, { uid: 'BAD UID', key: 'speed' }],
    }), t);
    expect(def.params).toEqual([]);
    expect(customEffectDef(entry('{nope'), t).params).toEqual([]);
  });
});

describe('putCustomEffect', () => {
  it('surfaces the service rejection message from the ApiResponse envelope', async () => {
    vi.resetModules();
    vi.doMock('./service', () => ({
      fetchService: async () => [],
      deleteService: async () => null,
      authFetchWithStatus: async () => ({
        status: 400,
        response: new Response(JSON.stringify({ error: true, msg: 'loop bound too large' }), { status: 400 }),
      }),
    }));
    const { putCustomEffect, getCustomEffects } = await import('./customEffects');
    expect(await putCustomEffect('fx1', { name: 'a', recipe: '{}', frag: '' })).toEqual({ error: 'loop bound too large' });
    expect(getCustomEffects()).toEqual([]);
    vi.doUnmock('./service');
  });
});

describe('deleteCustomEffect', () => {
  it('keeps the entry listed when the service does not confirm the delete', async () => {
    vi.resetModules();
    vi.doMock('./service', () => ({
      fetchService: async () => [{ id: 'fx1', name: 'a', recipe: '{}', updatedAt: 1, audio: false }],
      deleteService: async () => null,
      authFetchWithStatus: async () => ({ status: 0, response: null }),
    }));
    const { deleteCustomEffect, getCustomEffects, refreshCustomEffects } = await import('./customEffects');
    await refreshCustomEffects();
    expect(await deleteCustomEffect('fx1')).toBe(false);
    expect(getCustomEffects().map(e => e.id)).toEqual(['fx1']);
    vi.doUnmock('./service');
  });

  it('survives a non-JSON list response from an older service', async () => {
    vi.resetModules();
    vi.doMock('./service', () => ({
      fetchService: async () => { throw new SyntaxError('Unexpected token <'); },
      deleteService: async () => null,
      authFetchWithStatus: async () => ({ status: 0, response: null }),
    }));
    const { refreshCustomEffects, customEffectsLoaded } = await import('./customEffects');
    await expect(refreshCustomEffects()).resolves.toBeUndefined();
    expect(customEffectsLoaded()).toBe(false);
    vi.doUnmock('./service');
  });
});

const codeRecipe = (params: unknown) => ({ v: 1, kind: 'code', speed: 50, hue: 0, saturation: 1, contrast: 1, params });

describe('customEffectDef for a code effect', () => {
  it('turns its params into sliders, labeled as declared', () => {
    const def = customEffectDef(entry(codeRecipe([
      { name: 'u_aHue', label: 'Color A', min: 0, max: 1, def: 0.2 },
      { name: 'u_width', label: 'Width', min: 0.05, max: 1, def: 0.3 },
    ])), t);
    expect(def.params).toEqual([{ name: 'u_aHue', label: 'Color A' }, { name: 'u_width', label: 'Width' }]);
    expect(def.sensors).toBeUndefined();
    expect(def.audio).toBe(true);
  });

  it('gives each color the recipe declares a picker slot under its own name, and keeps Contrast', () => {
    const def = customEffectDef(entry({ ...codeRecipe([]), colors: [{ name: 'u_slime', label: 'Slime', hue: 0.33, sat: 1, val: 1 }] }), t);
    expect(def.colors).toEqual([{ id: 'slime', labelKey: '', label: 'Slime' }]);
    expect(def.keepsContrast).toBe(true);
    expect(customEffectDef(entry(codeRecipe([])), t)).not.toHaveProperty('colors');
  });

  it('shows no sliders for a malformed code recipe, never a block-knob guess', () => {
    const bad = { ...codeRecipe([{ name: 'time', label: 'x', min: 0, max: 1, def: 0 }]), blocks: [{ uid: 'b1', type: 'wipe' }], knobs: [{ uid: 'b1', key: 'speed' }] };
    expect(customEffectDef(entry(bad), t).params).toEqual([]);
  });
});

describe('studioTargetId', () => {
  it('passes a Studio effect id, and sends a code effect or nothing to the Studio default', async () => {
    vi.resetModules();
    vi.doMock('./service', () => ({
      fetchService: async () => [
        { id: 'fx1', name: 'a', recipe: JSON.stringify({ v: 1, blocks: [], speed: 50, hue: 0, saturation: 1, contrast: 1 }), updatedAt: 1, audio: false },
        { id: 'wmx', name: 'b', recipe: JSON.stringify(codeRecipe([])), updatedAt: 1, audio: false },
      ],
      deleteService: async () => null,
      authFetchWithStatus: async () => ({ status: 0, response: null }),
    }));
    const { refreshCustomEffects, studioTargetId, isCodeEffectId } = await import('./customEffects');
    await refreshCustomEffects();
    expect(studioTargetId('fx1')).toBe('fx1');
    expect(studioTargetId('wmx')).toBeNull();
    expect(studioTargetId(null)).toBeNull();
    expect(studioTargetId(undefined)).toBeNull();
    expect(isCodeEffectId('wmx')).toBe(true);
    expect(isCodeEffectId('nope')).toBe(false);
    vi.doUnmock('./service');
  });
});

describe('renameCustomEffect', () => {
  const load = async (reply: { ok: boolean; status: number; body: unknown } | null) => {
    vi.resetModules();
    const calls: { path: string; opts: { method?: string; body?: unknown } }[] = [];
    vi.doMock('./service', () => ({
      fetchService: async () => [{ id: 'wmx', name: 'old', recipe: '{}', updatedAt: 1, audio: false }],
      deleteService: async () => null,
      authFetchWithStatus: async (path: string, opts: { method?: string; body?: unknown }) => {
        calls.push({ path, opts });
        return reply ? { status: reply.status, response: { ok: reply.ok, json: async () => reply.body } } : { status: 0, response: null };
      },
    }));
    const mod = await import('./customEffects');
    await mod.refreshCustomEffects();
    return { mod, calls };
  };

  it('PATCHes only the name and publishes the entry with its unchanged fragHash', async () => {
    const { mod, calls } = await load({ ok: true, status: 200, body: { id: 'wmx', name: 'new', recipe: '{}', updatedAt: 2, fragHash: '0123456789abcdef', audio: false } });
    const result = await mod.renameCustomEffect('wmx', 'new');
    expect('entry' in result).toBe(true);
    expect(calls[0]).toEqual({ path: '/lighting/custom-effects/wmx', opts: { method: 'PATCH', body: { name: 'new' } } });
    expect(mod.getCustomEffects()[0].name).toBe('new');
    expect(mod.getCustomEffects()[0].fragHash).toBe('0123456789abcdef');
    vi.doUnmock('./service');
  });

  it('flags name collisions on 409 or legacy 400 and leaves generic failures untagged', async () => {
    const { mod: m409 } = await load({ ok: false, status: 409, body: { error: true, msg: 'another effect already uses this name' } });
    expect(await m409.renameCustomEffect('wmx', 'new')).toEqual({ error: 'another effect already uses this name', taken: true });
    expect(m409.getCustomEffects()[0].name).toBe('old');

    const { mod: m400 } = await load({ ok: false, status: 400, body: { error: true, msg: 'another effect already uses this name' } });
    expect(await m400.renameCustomEffect('wmx', 'new')).toEqual({ error: 'another effect already uses this name', taken: true });

    const { mod: m500 } = await load({ ok: false, status: 500, body: { error: true, msg: 'boom' } });
    expect(await m500.renameCustomEffect('wmx', 'new')).toEqual({ error: 'boom' });

    expect(await (await load(null)).mod.renameCustomEffect('wmx', 'n')).toEqual({ error: 'HTTP unreachable' });
    vi.doUnmock('./service');
  });
});

describe('reportCustomEffectPreviewError', () => {
  it('posts once per effect and source', () => {
    vi.mocked(postService).mockClear();
    reportCustomEffectPreviewError('fx9', 'src-a', 'bad');
    reportCustomEffectPreviewError('fx9', 'src-a', 'bad');
    reportCustomEffectPreviewError('fx9', 'src-b', 'bad');
    reportCustomEffectPreviewError('fx9', 'src-c', '  ');
    expect(postService).toHaveBeenCalledTimes(2);
    expect(postService).toHaveBeenCalledWith('/lighting/custom-effects/fx9/preview-error', { error: 'bad', frag: 'src-a' });
  });
});
