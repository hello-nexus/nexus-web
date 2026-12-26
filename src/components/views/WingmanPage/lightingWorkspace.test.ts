import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WingmanExchange } from '../../../api/wingman';
import type { SavedCodeEffect } from '../../../panel/widgets/lighting/studio/studioLibrary';

const lightingMocks = vi.hoisted(() => ({
  fetchCurrentSync: vi.fn(),
  fetchAnimateSettings: vi.fn(),
  setLightingPaused: vi.fn(),
  startAnimate: vi.fn(),
}));
vi.mock('../../../api/lighting', () => lightingMocks);

import {
  applyLightingEffect,
  codeEffectState,
  createdEffectIdFromExchange,
  effectIdFromSessionKey,
  isLightingDraftKey,
  isLightingSessionKey,
  isWidgetDraftKey,
  lightingAskPrompt,
  lightingSessionKey,
  lightingTextLimit,
  newLightingDraftSessionKey,
  orderEffects,
  savedEffectLook,
  writtenEffectIdsFromExchange,
} from './lightingWorkspace';
import { newDraftSessionKey } from '../../../hooks/useWidgetSessions';

const SERVICE_EFFECT_KEY_RE = /^effect-[a-z0-9]{1,32}$/;
const SERVICE_EFFECT_DRAFT_RE = /^draft-effect-[A-Za-z0-9]{8,64}$/;

const effect = (id: string, name: string, updatedAt: number): SavedCodeEffect => ({
  id,
  name,
  updatedAt,
  marketId: null,
  marketAuthor: null,
  downloaded: null,
  recipe: {
    v: 1,
    kind: 'code',
    params: [{ name: 'u_glow', label: 'Glow', min: 0, max: 1, def: 0.4 }],
    speed: 60,
    hue: 0.25,
    saturation: 1.1,
    contrast: 1.2,
  },
});

const baseExchange = (actions: WingmanExchange['actions']): WingmanExchange => ({
  id: 'e1',
  ts: '2026-01-01T00:00:00Z',
  question: 'make aurora',
  answer: 'Done',
  provider: 'nexus-cloud',
  model: 'auto',
  effort: 'medium',
  usage: null,
  error: null,
  durationMs: 100,
  actions,
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe('lightingWorkspace', () => {
  it('uses server-side effect-<id> session keys distinct from draft keys', () => {
    const a = lightingSessionKey('wmbeacon1234');
    const b = lightingSessionKey('wmsweep5678');
    expect(a).toBe('effect-wmbeacon1234');
    expect(a).toMatch(SERVICE_EFFECT_KEY_RE);
    expect(b).toMatch(SERVICE_EFFECT_KEY_RE);
    expect(effectIdFromSessionKey(a)).toBe('wmbeacon1234');
    expect(effectIdFromSessionKey('effect-../bad')).toBeNull();
    expect(effectIdFromSessionKey('draft-effect-abc12345')).toBeNull();
    expect(isLightingSessionKey(a)).toBe(true);
    expect(isLightingDraftKey(a)).toBe(false);
    expect(isWidgetDraftKey(a)).toBe(false);
  });

  it('creates service-valid unattached lighting draft keys distinct from widget drafts and bound effect keys', () => {
    const lDraft = newLightingDraftSessionKey();
    const wDraft = newDraftSessionKey();
    expect(lDraft).toMatch(SERVICE_EFFECT_DRAFT_RE);
    expect(isLightingDraftKey(lDraft)).toBe(true);
    expect(isLightingSessionKey(lDraft)).toBe(false);
    expect(isWidgetDraftKey(lDraft)).toBe(false);
    expect(isWidgetDraftKey(wDraft)).toBe(true);
    expect(isLightingDraftKey(wDraft)).toBe(false);
  });

  it('orders touched effects first, then newest saved first', () => {
    const list = [effect('a', 'A', 10), effect('b', 'B', 30), effect('c', 'C', 20)];
    expect(orderEffects(list, []).map(e => e.id)).toEqual(['b', 'c', 'a']);
    expect(orderEffects(list, ['a']).map(e => e.id)).toEqual(['a', 'b', 'c']);
  });

  it('formats create and update prompts and subtracts fixed wrapper text from the length limit', () => {
    const t = (key: string, params?: Record<string, string | number>) =>
      `${key}:${params?.name ?? ''}:${params?.request ?? ''}`;
    expect(lightingAskPrompt(t, 'aurora', null)).toBe('wingman.lighting.askCreate::aurora');
    expect(lightingAskPrompt(t, 'slower', effect('wm1', 'Beacon', 1))).toBe('wingman.lighting.askUpdate:Beacon (wm1):slower');
    expect(lightingTextLimit(t, effect('wm1', 'Beacon', 1))).toBeLessThan(lightingTextLimit(t, null));
  });

  it('extracts only validated JSON save payloads from create_lighting_effect and rejects guide echoes', () => {
    expect(createdEffectIdFromExchange(baseExchange([
      { tool: 'create_lighting_effect', args: {}, ok: true, summary: 'guide text', ts: '2026-01-01T00:00:00Z' },
      { tool: 'create_lighting_effect', args: {}, ok: false, summary: '{"ok":true,"key":"custom:wmbad"}', ts: '2026-01-01T00:00:01Z' },
      { tool: 'create_lighting_effect', args: {}, ok: true, summary: '{"ok":true,"key":"custom:wmaurora123","name":"Aurora","status":"created"}', ts: '2026-01-01T00:00:02Z' },
    ]))).toBe('wmaurora123');

    // A guide lookup echoing an untrusted effect name containing a fake key payload must not match.
    expect(createdEffectIdFromExchange(baseExchange([
      { tool: 'create_lighting_effect', args: {}, ok: true, summary: 'There is no Wingman effect named "{"ok":true,"key":"custom:wmother"}", so this is the guide.', ts: '2026-01-01T00:00:00Z' },
    ]))).toBeNull();

    // ok: false or invalid id is rejected.
    expect(createdEffectIdFromExchange(baseExchange([
      { tool: 'create_lighting_effect', args: {}, ok: true, summary: '{"ok":false,"key":"custom:wm1"}', ts: '2026-01-01T00:00:00Z' },
      { tool: 'create_lighting_effect', args: {}, ok: true, summary: '{"ok":true,"key":"custom:../escape"}', ts: '2026-01-01T00:00:01Z' },
    ]))).toBeNull();

    // Truncated 200-char JSON summary with valid anchored prefix still matches.
    expect(createdEffectIdFromExchange(baseExchange([
      { tool: 'create_lighting_effect', args: {}, ok: true, summary: '{"ok":true,"key":"custom:wmtrunc1","name":"Aurora","note":"Saved, but truncated...', ts: '2026-01-01T00:00:00Z' },
    ]))).toBe('wmtrunc1');

    // Multi-effect turn: newly created effects precede replaced effects, preserving call order and deduplicating.
    expect(writtenEffectIdsFromExchange(baseExchange([
      { tool: 'create_lighting_effect', args: {}, ok: true, summary: '{"ok":true,"key":"custom:wmold","name":"Old","status":"replaced"}', ts: '2026-01-01T00:00:00Z' },
      { tool: 'create_lighting_effect', args: {}, ok: true, summary: '{"ok":true,"key":"custom:wmnew1","name":"New1","status":"created"}', ts: '2026-01-01T00:00:01Z' },
      { tool: 'create_lighting_effect', args: {}, ok: true, summary: '{"ok":true,"key":"custom:wmnew2","name":"New2","status":"created"}', ts: '2026-01-01T00:00:02Z' },
      { tool: 'create_lighting_effect', args: {}, ok: true, summary: '{"ok":true,"key":"custom:wmnew1","name":"New1","status":"replaced"}', ts: '2026-01-01T00:00:03Z' },
    ]))).toEqual(['wmnew1', 'wmnew2', 'wmold']);

    expect(createdEffectIdFromExchange(baseExchange([]))).toBeNull();
  });

  it('builds the shader preview state from a code recipe and its param defaults', () => {
    expect(codeEffectState(effect('wm1', 'Beacon', 1))).toEqual({
      speed: 60,
      intensity: 1,
      hue: 0.25,
      colorize: 0,
      saturation: 1.1,
      contrast: 1.2,
      params: { u_glow: 0.4 },
    });
  });

  it('resolves saved Lighting-page looks from states, falling back to selected template slot then defaults', () => {
    const key = 'custom:wm1';
    const state = { speed: 75, intensity: 0.8, hue: 0.3, colorize: 0.2, saturation: 1.4, contrast: 0.9, params: { u_glow: 0.7 } };
    const slot1 = { speed: 20, intensity: 0.5, hue: 0.6, colorize: 0, saturation: 1, contrast: 1, params: { u_glow: 0.2 } };
    expect(savedEffectLook({ effect: key, states: { [key]: state }, templates: { [key]: { selected: 1, slots: [state, slot1] } } }, key)).toEqual(state);
    expect(savedEffectLook({ effect: key, states: {}, templates: { [key]: { selected: 1, slots: [state, slot1] } } }, key)).toEqual(slot1);
    expect(savedEffectLook({ effect: key, states: {}, templates: {} }, key)).toMatchObject({ speed: 50, intensity: 1, hue: 0, params: {} });
  });

  it('applies an effect using its saved look, unpauses only after startAnimate succeeds on a paused same effect, and leaves pause untouched on failure', async () => {
    const key = 'custom:wm1';
    const saved = { speed: 80, intensity: 0.9, hue: 0.4, colorize: 0.1, saturation: 1.3, contrast: 1.1, params: { u_glow: 0.85 } };
    const order: string[] = [];
    lightingMocks.fetchCurrentSync.mockResolvedValue({ sync: key, paused: true });
    lightingMocks.fetchAnimateSettings.mockResolvedValue({ effect: key, states: { [key]: saved }, templates: {} });
    lightingMocks.startAnimate.mockImplementation(async () => { order.push('start'); return { error: false }; });
    lightingMocks.setLightingPaused.mockImplementation(async () => { order.push('unpause'); return { paused: false }; });

    expect(await applyLightingEffect(key)).toBe(true);
    expect(order).toEqual(['start', 'unpause']);
    expect(lightingMocks.setLightingPaused).toHaveBeenCalledExactlyOnceWith(false);
    expect(lightingMocks.startAnimate).toHaveBeenCalledExactlyOnceWith(
      key, 80, 0.9, 0.4, 0.1, 1.3, 1.1, { u_glow: 0.85 }, true, undefined,
    );

    // Paused on the same effect, but startAnimate fails (e.g. HTTP 409): pause state must stay untouched.
    vi.clearAllMocks();
    lightingMocks.fetchCurrentSync.mockResolvedValue({ sync: key, paused: true });
    lightingMocks.fetchAnimateSettings.mockResolvedValue({ effect: key, states: { [key]: saved }, templates: {} });
    lightingMocks.startAnimate.mockResolvedValue(null);
    expect(await applyLightingEffect(key)).toBe(false);
    expect(lightingMocks.setLightingPaused).not.toHaveBeenCalled();

    // Paused on a different effect: switching clears _paused atomically in the engine, so setLightingPaused is never called (success or failure).
    vi.clearAllMocks();
    lightingMocks.fetchCurrentSync.mockResolvedValue({ sync: 'fire', paused: true });
    lightingMocks.fetchAnimateSettings.mockResolvedValue({ effect: 'fire', states: {}, templates: {} });
    lightingMocks.startAnimate.mockResolvedValue({ error: false });
    expect(await applyLightingEffect(key)).toBe(true);
    expect(lightingMocks.setLightingPaused).not.toHaveBeenCalled();

    // Paused on the same effect when setLightingPaused itself fails: Apply reports failure.
    vi.clearAllMocks();
    lightingMocks.fetchCurrentSync.mockResolvedValue({ sync: key, paused: true });
    lightingMocks.fetchAnimateSettings.mockResolvedValue({ effect: key, states: {}, templates: {} });
    lightingMocks.startAnimate.mockResolvedValue({ error: false });
    lightingMocks.setLightingPaused.mockResolvedValue(null);
    expect(await applyLightingEffect(key)).toBe(false);

    // Returns false without overwriting saved sliders when fetchAnimateSettings fails.
    vi.clearAllMocks();
    lightingMocks.fetchCurrentSync.mockResolvedValue({ sync: 'none', paused: false });
    lightingMocks.fetchAnimateSettings.mockResolvedValue(null);
    expect(await applyLightingEffect(key)).toBe(false);
    expect(lightingMocks.startAnimate).not.toHaveBeenCalled();
  });
});
