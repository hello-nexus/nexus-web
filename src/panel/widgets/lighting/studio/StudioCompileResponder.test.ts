import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  post: vi.fn(),
  refresh: vi.fn(),
  invalidate: vi.fn(),
}));
vi.mock('../../../../api/service', () => ({ postService: h.post }));
vi.mock('../../../../api/lighting', () => ({ invalidateShaderSource: h.invalidate }));
vi.mock('../../../../api/customEffects', async orig => ({
  ...(await orig<typeof import('../../../../api/customEffects')>()),
  refreshCustomEffects: h.refresh,
}));

import { handleStudioFrame } from './StudioCompileResponder';
import { answerStudioRequest, normalizeRecipe } from './studioRequests';

const wheelRecipe = {
  blocks: [{ type: 'plasma' }, { type: 'wheelcolor' }],
  hue: 0.6,
  colorize: 0.4,
};

beforeEach(() => {
  h.post.mockReset().mockResolvedValue({});
  h.refresh.mockReset().mockResolvedValue(undefined);
  h.invalidate.mockReset();
});

describe('answerStudioRequest', () => {
  it('compiles a recipe with omitted ids and defaults into a baked fragment', () => {
    const reply = answerStudioRequest({ kind: 'compile', requestId: 'a', recipe: JSON.stringify(wheelRecipe) });
    expect(reply?.errors).toBeUndefined();
    expect(reply?.frag).toMatch(/^#version 330 core/);
    expect(reply?.recipe?.v).toBe(1);
    expect(reply?.recipe?.blocks.every(b => /^[a-z0-9]{1,24}$/.test(b.uid))).toBe(true);
    expect(reply?.recipe?.hue).toBe(0.6);
  });

  it('reports unknown blocks and params', () => {
    const bad = { blocks: [{ type: 'nope' }] };
    expect(answerStudioRequest({ kind: 'compile', recipe: JSON.stringify(bad) })?.errors?.[0]).toContain("unknown block type 'nope'");
    const badParam = { blocks: [{ type: 'plasma', params: { bogus: 1 } }, { type: 'wheelcolor' }] };
    expect(answerStudioRequest({ kind: 'compile', recipe: JSON.stringify(badParam) })?.errors?.[0]).toContain("unknown param 'bogus'");
  });

  it('reports invalid JSON and stage limits', () => {
    expect(answerStudioRequest({ kind: 'compile', recipe: '{' })?.errors).toEqual(['recipe is not valid JSON']);
    const noColor = normalizeRecipe({ blocks: [{ type: 'plasma' }] });
    expect('errors' in noColor && noColor.errors).toContain('exactly one color block is required');
  });

  it('clamps param values into range', () => {
    const r = normalizeRecipe({ blocks: [{ type: 'glow', params: { amount: 99 } }, { type: 'plasma' }, { type: 'wheelcolor' }] });
    expect('recipe' in r && r.recipe.blocks[0].params.amount).toBe(2);
  });

  it('serves a catalog without palette or colors blocks', () => {
    const reply = answerStudioRequest({ kind: 'catalog', requestId: 'c' });
    const types = (reply?.catalog as { blocks: { type: string }[] }).blocks.map(b => b.type);
    expect(types).toContain('wheelcolor');
    expect(types).not.toContain('palette');
    expect(types).not.toContain('colors');
  });

  it('ignores a frame that is not a request', () => {
    expect(answerStudioRequest({ kind: 'other' })).toBeNull();
  });
});

describe('handleStudioFrame', () => {
  it('posts the reply once per request id', async () => {
    const frame = { kind: 'compile', requestId: 'dedupe1', recipe: JSON.stringify(wheelRecipe) };
    await handleStudioFrame(frame);
    await handleStudioFrame(frame);
    expect(h.post).toHaveBeenCalledTimes(1);
    expect(h.post.mock.calls[0][0]).toBe('/lighting/studio-compile/dedupe1');
    expect(h.post.mock.calls[0][1].frag).toMatch(/^#version/);
  });

  it('posts errors for a bad recipe', async () => {
    await handleStudioFrame({ kind: 'compile', requestId: 'bad1', recipe: '{"blocks":[]}' });
    expect(h.post.mock.calls[0][1].errors).toBeDefined();
  });

  it('refreshes the list and drops the cached source on a saved frame', async () => {
    await handleStudioFrame({ kind: 'saved', effectId: 'fx1' });
    expect(h.invalidate).toHaveBeenCalledWith('custom:fx1');
    expect(h.refresh).toHaveBeenCalled();
    expect(h.post).not.toHaveBeenCalled();
  });

  it('skips the reply when another tab holds the lock', async () => {
    const request = vi.fn(async (_n: string, _o: unknown, cb: (l: unknown) => Promise<void>) => cb(null));
    Object.defineProperty(navigator, 'locks', { value: { request }, configurable: true });
    await handleStudioFrame({ kind: 'compile', requestId: 'locked1', recipe: JSON.stringify(wheelRecipe) });
    expect(h.post).not.toHaveBeenCalled();
    Reflect.deleteProperty(navigator, 'locks');
  });
});
