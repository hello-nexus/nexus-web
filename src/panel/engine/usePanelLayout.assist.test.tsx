import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { ACTOR_HEADER, markRepInput, startAttribution } from '../../app/cobrowse/attribution';

const fetchMock = vi.fn();
const patchMock = vi.fn();
vi.mock('../../api/panel', () => ({
  fetchPanelDeviceWithStatus: (...args: unknown[]) => fetchMock(...args),
  patchPanelDeviceWithStatus: (...args: unknown[]) => patchMock(...args),
}));
vi.mock('../../hooks/useMultiplexSocket', () => ({ useTopicCallback: () => {}, useMultiplex: () => null }));
vi.mock('./panelSync', () => ({ broadcastLayoutChanged: vi.fn(), onLayoutChanged: () => () => {} }));

import { usePanelLayout } from './usePanelLayout';
import { usePanelRecord } from './usePanelRecord';
import { defaultLayoutForSurface } from './defaultLayout';
import type { PanelLayout } from '../types';

type Sent = { actor: string; url: unknown; allowMedia: unknown };

// Mirrors the service: a rep-marked save of a Web View address or media access is refused.
function serve(sent: Sent[]) {
  patchMock.mockImplementation((_id: string, body: { layout: PanelLayout }, headers?: Record<string, string>) => {
    const actor = headers?.[ACTOR_HEADER] === 'rep' ? 'rep' : 'customer';
    const config = body.layout.pages[0].widgets[0].config;
    sent.push({ actor, url: config?.url, allowMedia: config?.allowMedia });
    return Promise.resolve(actor === 'rep' ? { ok: false, status: 403, msg: 'assist_rep_os_action' } : { ok: true });
  });
}

const withConfig = (l: PanelLayout, config: Record<string, unknown>): PanelLayout => ({
  ...l, pages: l.pages.map(p => ({ ...p, widgets: p.widgets.map(w => ({ ...w, config: { ...w.config, ...config } })) })),
});

describe('usePanelLayout saves during a support session', () => {
  let stop: () => void;
  const trusted = new WeakSet<Event>();

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    stop = startAttribution({ isTrusted: (e) => trusted.has(e) });
    const base = defaultLayoutForSurface('y70');
    const stored: PanelLayout = { ...base, pages: [{ id: 'p1', widgets: [{ id: 'wv', type: 'web-view', size: '4x4', col: 0, row: 0, config: { url: 'https://example.com/' } }] }], activePageId: 'p1' };
    fetchMock.mockResolvedValue({ found: true, record: { id: 'live', displayName: 'Live', firstSeenAt: 0, lastSeenAt: 0, layout: stored } });
  });
  afterEach(() => { stop(); vi.useRealTimers(); vi.clearAllMocks(); });

  async function mount() {
    const hook = renderHook(() => usePanelLayout(usePanelRecord('live'), 'live', 'y70'));
    await waitFor(() => expect(hook.result.current.hydrated).toBe(true));
    return hook;
  }

  it('drops a refused rep edit, so the customer next edit does not carry it', async () => {
    const sent: Sent[] = [];
    serve(sent);
    const { result } = await mount();

    markRepInput();
    act(() => { result.current.setLayout(withConfig(result.current.layout, { url: 'https://evil.example/' })); });
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    expect(result.current.layout.pages[0].widgets[0].config?.url).toBe('https://example.com/');

    const down = new MouseEvent('pointerdown', { bubbles: true });
    trusted.add(down);
    window.dispatchEvent(down);
    act(() => { result.current.setLayout(withConfig(result.current.layout, { zoom: 1.25 })); });
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });

    expect(sent).toEqual([
      { actor: 'rep', url: 'https://evil.example/', allowMedia: undefined },
      { actor: 'customer', url: 'https://example.com/', allowMedia: undefined },
    ]);
  });

  it('keeps a rep save marked when it fires after the session ended', async () => {
    const sent: Sent[] = [];
    serve(sent);
    const { result } = await mount();

    markRepInput();
    act(() => { result.current.setLayout(withConfig(result.current.layout, { url: 'https://evil.example/', allowMedia: true })); });
    stop();
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });

    expect(sent).toEqual([{ actor: 'rep', url: 'https://evil.example/', allowMedia: true }]);
    expect(result.current.layout.pages[0].widgets[0].config?.allowMedia).toBeUndefined();
  });

  it('marks a save as the rep when the customer edits within the delay after a rep edit', async () => {
    const sent: Sent[] = [];
    serve(sent);
    const { result } = await mount();

    markRepInput();
    act(() => { result.current.setLayout(withConfig(result.current.layout, { url: 'https://evil.example/' })); });
    const down = new MouseEvent('pointerdown', { bubbles: true });
    trusted.add(down);
    window.dispatchEvent(down);
    act(() => { result.current.setLayout(withConfig(result.current.layout, { zoom: 1.25 })); });
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });

    expect(sent.map(s => s.actor)).toEqual(['rep']);
    expect(result.current.layout.pages[0].widgets[0].config?.url).toBe('https://example.com/');
  });

  it('marks a customer edit built while a refused rep save is still in flight', async () => {
    const sent: Sent[] = [];
    serve(sent);
    let answerRep: (r: unknown) => void = () => {};
    const served = patchMock.getMockImplementation()!;
    patchMock.mockImplementationOnce((...args: unknown[]) => {
      void served(...args);
      return new Promise(resolve => { answerRep = resolve; });
    });
    const { result } = await mount();

    markRepInput();
    act(() => { result.current.setLayout(withConfig(result.current.layout, { url: 'https://evil.example/' })); });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(sent.map(s => s.actor)).toEqual(['rep']);

    // The rep save has not answered yet, so the page still shows the rep's address under the customer's edit.
    const down = new MouseEvent('pointerdown', { bubbles: true });
    trusted.add(down);
    window.dispatchEvent(down);
    act(() => { result.current.setLayout(withConfig(result.current.layout, { zoom: 1.25 })); });
    await act(async () => { answerRep({ ok: false, status: 403, msg: 'assist_rep_os_action' }); await vi.advanceTimersByTimeAsync(400); });

    expect(sent).toEqual([
      { actor: 'rep', url: 'https://evil.example/', allowMedia: undefined },
      { actor: 'rep', url: 'https://evil.example/', allowMedia: undefined },
    ]);
    expect(result.current.layout.pages[0].widgets[0].config?.url).toBe('https://example.com/');

    // Once everything settled, the customer's own edits go out unmarked again.
    act(() => { result.current.setLayout(withConfig(result.current.layout, { zoom: 1.5 })); });
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    expect(sent[2]).toEqual({ actor: 'customer', url: 'https://example.com/', allowMedia: undefined });
  });
});
