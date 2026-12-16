import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AssistTransportLike, AssistUiFrameLike } from '../api/assistTransport';
import { createMemoryStorage, isMirrored, startRepUiMirror } from './assistUiMirror';

function fakeTransport() {
  const sent: unknown[] = [];
  let listener: ((f: AssistUiFrameLike) => void) | null = null;
  const transport = {
    sendUiFrame: vi.fn(async (f: unknown) => { sent.push(f); }),
    onUiFrame: (l: (f: AssistUiFrameLike) => void) => { listener = l; return () => { listener = null; }; },
  } as unknown as AssistTransportLike;
  return { transport, sent, emit: (f: AssistUiFrameLike) => listener?.(f) };
}

describe('assistUiMirror', () => {
  const real = Object.getOwnPropertyDescriptor(window, 'localStorage');
  afterEach(() => { if (real) Object.defineProperty(window, 'localStorage', real); });

  it('never mirrors tokens or device identity keys', () => {
    expect(isMirrored('nexus_settings')).toBe(true);
    expect(isMirrored('nexus.lighting.simpleReversed')).toBe(true);
    expect(isMirrored('nexus.token')).toBe(false);
    expect(isMirrored('nexus.refreshToken')).toBe(false);
    expect(isMirrored('other')).toBe(false);
  });

  it('memory storage behaves like Storage and reports writes', () => {
    const writes: Array<[string, string | null]> = [];
    const s = createMemoryStorage((k, v) => writes.push([k, v]));
    s.setItem('a', '1');
    expect(s.getItem('a')).toBe('1');
    expect(s.length).toBe(1);
    s.removeItem('a');
    expect(s.getItem('a')).toBeNull();
    expect(writes).toEqual([['a', '1'], ['a', null]]);
  });

  it('keeps the rep in memory only, applies the customer snapshot, and sends rep changes back', () => {
    const before = window.localStorage;
    const { transport, sent, emit } = fakeTransport();
    const stop = startRepUiMirror(transport);
    expect(window.localStorage).not.toBe(before);

    emit({ t: 'ui_state', snapshot: { 'nexus.lighting.simpleReversed': '1', 'nexus.token': 'x' }, from: 'customer', seq: 1 });
    expect(window.localStorage.getItem('nexus.lighting.simpleReversed')).toBe('1');
    expect(window.localStorage.getItem('nexus.token')).toBeNull();
    expect(sent).toEqual([]);

    window.localStorage.setItem('nexus.lighting.simpleReversed', '0');
    window.localStorage.setItem('unrelated', 'x');
    expect(sent).toEqual([{ t: 'ui_state', key: 'nexus.lighting.simpleReversed', value: '0' }]);
    expect(before.getItem('nexus.lighting.simpleReversed')).toBeNull();

    stop();
    expect(window.localStorage).toBe(before);
  });
});
