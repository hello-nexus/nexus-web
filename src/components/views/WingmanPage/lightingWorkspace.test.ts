import { describe, expect, it } from 'vitest';
import type { WingmanExchange } from '../../../api/wingman';
import type { SavedCodeEffect } from '../../../panel/widgets/lighting/studio/studioLibrary';
import {
  codeEffectState,
  createdEffectIdFromExchange,
  isLightingDraftKey,
  isLightingSessionKey,
  isWidgetDraftKey,
  lightingAskPrompt,
  lightingSessionKey,
  lightingTextLimit,
  newLightingDraftSessionKey,
  orderEffects,
} from './lightingWorkspace';
import { newDraftSessionKey } from '../../../hooks/useWidgetSessions';

const SERVICE_DRAFT_RE = /^draft-[A-Za-z0-9]{8,64}$/;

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

describe('lightingWorkspace', () => {
  it('derives a stable service-valid draft key per effect id without collisions', () => {
    const a = lightingSessionKey('wmbeacon1234');
    const b = lightingSessionKey('wmsweep5678');
    expect(a).toBe(lightingSessionKey('wmbeacon1234'));
    expect(a).not.toBe(b);
    expect(a).toMatch(SERVICE_DRAFT_RE);
    expect(b).toMatch(SERVICE_DRAFT_RE);
    expect(isLightingSessionKey(a)).toBe(true);
    expect(isLightingDraftKey(a)).toBe(false);
    expect(isWidgetDraftKey(a)).toBe(false);
  });

  it('creates service-valid unattached lighting draft keys distinct from widget drafts and bound effect keys', () => {
    const lDraft = newLightingDraftSessionKey();
    const wDraft = newDraftSessionKey();
    expect(lDraft).toMatch(SERVICE_DRAFT_RE);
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
    expect(lightingAskPrompt(t, 'slower', effect('wm1', 'Beacon', 1))).toBe('wingman.lighting.askUpdate:Beacon:slower');
    expect(lightingTextLimit(t, effect('wm1', 'Beacon', 1))).toBeLessThan(lightingTextLimit(t, null));
  });

  it('extracts the last saved lighting effect id from an exchange', () => {
    const exchange: WingmanExchange = {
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
      actions: [
        { tool: 'create_lighting_effect', args: {}, ok: true, summary: 'guide text', ts: '2026-01-01T00:00:00Z' },
        { tool: 'create_lighting_effect', args: {}, ok: false, summary: '{"ok":true,"key":"custom:wmbad"}', ts: '2026-01-01T00:00:01Z' },
        { tool: 'create_lighting_effect', args: {}, ok: true, summary: '{"ok":true,"key":"custom:wmaurora123","name":"Aurora","status":"created"}', ts: '2026-01-01T00:00:02Z' },
      ],
    };
    expect(createdEffectIdFromExchange(exchange)).toBe('wmaurora123');
    expect(createdEffectIdFromExchange({ ...exchange, actions: [] })).toBeNull();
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
});
