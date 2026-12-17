import { useEffect } from 'react';
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ACTOR_HEADER, markRepInput, startAttribution } from '../app/cobrowse/attribution';
import { UiSettingsProvider, useUiSettings } from './useUiSettings';

const h = vi.hoisted(() => ({
  fetchPreferences: vi.fn(),
  savePreferences: vi.fn(),
  // Stable identity, or reload()'s deps change every render and the mount effect loops.
  setLanguage: vi.fn(),
}));
vi.mock('../lib/i18n', () => ({ useTranslation: () => ({ t: (k: string) => k, setLanguage: h.setLanguage }) }));
vi.mock('../api/profiles', async (orig) => ({
  ...(await orig<typeof import('../api/profiles')>()),
  fetchPreferences: h.fetchPreferences,
  savePreferences: h.savePreferences,
}));
vi.mock('./useMultiplexSocket', () => ({ useTopicCallback: () => {} }));

const latest: { current: ReturnType<typeof useUiSettings> | null } = { current: null };
function Probe() {
  const value = useUiSettings();
  useEffect(() => { latest.current = value; });
  return null;
}

describe('settings saves a rep started', () => {
  let stop: () => void;
  const trusted = new WeakSet<Event>();
  beforeEach(async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    h.fetchPreferences.mockResolvedValue({ ui: { endConflictsOnLaunch: false, autoKillConflictsAtStartup: false } });
    h.savePreferences.mockResolvedValue({});
    stop = startAttribution({ isTrusted: (e) => trusted.has(e) });
    await act(async () => { render(<UiSettingsProvider serviceOnline manageDom={false}><Probe /></UiSettingsProvider>); });
  });
  afterEach(() => {
    stop();
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('a rep toggle of end-programs-on-launch, then session end inside the delay, goes out marked', async () => {
    markRepInput();
    act(() => { latest.current!.update({ endConflictsOnLaunch: true }); });
    stop();
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    const sent = h.savePreferences.mock.calls.find(([patch]) => JSON.stringify(patch).includes('endConflictsOnLaunch'));
    expect(sent?.[1]).toEqual({ [ACTOR_HEADER]: 'rep' });
  });

  it('a refused rep toggle reloads the stored settings', async () => {
    h.savePreferences.mockResolvedValue(null);
    const reads = h.fetchPreferences.mock.calls.length;
    markRepInput();
    act(() => { latest.current!.update({ autoKillConflictsAtStartup: true }); });
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    expect(h.fetchPreferences.mock.calls.length).toBeGreaterThan(reads);
    expect(latest.current!.settings.autoKillConflictsAtStartup).toBe(false);
  });

  it('marks a customer change made while a rep save is still unanswered', async () => {
    let answerRep: (v: unknown) => void = () => {};
    h.savePreferences.mockImplementationOnce(() => new Promise(resolve => { answerRep = resolve; }));
    markRepInput();
    act(() => { latest.current!.update({ endConflictsOnLaunch: true }); });
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });

    const down = new MouseEvent('pointerdown', { bubbles: true });
    trusted.add(down);
    window.dispatchEvent(down);
    act(() => { latest.current!.update({ autoKillConflictsAtStartup: true }); });
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    expect(h.savePreferences.mock.calls[1]).toEqual([{ ui: { autoKillConflictsAtStartup: true } }, { [ACTOR_HEADER]: 'rep' }]);

    await act(async () => { answerRep(null); await vi.advanceTimersByTimeAsync(400); });
  });

  it('a customer toggle stays unmarked', async () => {
    act(() => { latest.current!.update({ endConflictsOnLaunch: true }); });
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    expect(h.savePreferences).toHaveBeenCalledWith({ ui: { endConflictsOnLaunch: true } }, undefined);
  });
});
