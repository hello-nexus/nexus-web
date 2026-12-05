import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SystemAccentSync } from './SystemAccentSync';

// Drive the component in isolation: a mocked useUiSettings whose `settings` the
// test mutates to model a profile switch, and a mocked host bridge whose accent
// push the test fires by hand. vi.hoisted keeps the holder reachable from the
// hoisted vi.mock factories.
const h = vi.hoisted(() => ({
  update: vi.fn(),
  settings: { accentSource: 'system' as 'system' | 'custom', accentColor: '#0000ff' },
  accentSourceKnown: true,
  accentCb: null as null | ((hex: string) => void),
  topicCb: null as null | ((frame: unknown) => void),
  requestSystemAccent: vi.fn(),
  fetchSystemAccent: vi.fn(),
}));

vi.mock('../hooks/useUiSettings', () => ({
  useUiSettings: () => ({ settings: h.settings, update: h.update, accentSourceKnown: h.accentSourceKnown }),
}));
vi.mock('./windowActions', () => ({
  requestSystemAccent: h.requestSystemAccent,
  subscribeSystemAccent: (cb: (hex: string) => void) => {
    h.accentCb = cb;
    return () => { h.accentCb = null; };
  },
}));
vi.mock('../api/service', () => ({ fetchSystemAccent: h.fetchSystemAccent }));
vi.mock('../hooks/useMultiplexSocket', () => ({
  useTopicCallback: (_t: string, _e: boolean, onFrame: (frame: unknown) => void) => { h.topicCb = onFrame; },
}));

beforeEach(() => {
  // A native shell handled the request by default - the no-shell fetch path
  // is opt-in per test.
  h.requestSystemAccent.mockReturnValue(true);
  h.fetchSystemAccent.mockResolvedValue(null);
});

afterEach(() => {
  vi.clearAllMocks();
  h.settings = { accentSource: 'system', accentColor: '#0000ff' };
  h.accentSourceKnown = true;
  h.accentCb = null;
  h.topicCb = null;
});

describe('SystemAccentSync', () => {
  // Regression: a profile saved under a red OS accent stores accentColor=red.
  // After the OS accent changes to blue (under another profile), switching back
  // reloads the stale red. The OS accent must win - the component re-asserts it
  // because its effect now also depends on settings.accentColor, not just the
  // (profile-invariant) accentSource.
  it('re-applies the live OS accent when a profile switch reloads a stale stored accent', () => {
    // Profile B is active and already synced to the live OS accent (blue).
    h.settings = { accentSource: 'system', accentColor: '#0000ff' };
    const { rerender } = render(<SystemAccentSync />);

    // Host pushes the current OS accent (blue) - already matches, no write.
    act(() => h.accentCb!('#0000ff'));
    expect(h.update).not.toHaveBeenCalled();

    // Switch back to Profile A: reload() applies its stored accentColor (red,
    // frozen from when the OS accent was red).
    h.settings = { accentSource: 'system', accentColor: '#ff0000' };
    rerender(<SystemAccentSync />);

    // The fix: the live OS accent (blue) overrides the reloaded stale red.
    expect(h.update).toHaveBeenCalledWith({ accentColor: '#0000ff' });
    expect(h.update).toHaveBeenCalledTimes(1);

    // The real update() folds accentColor back into settings; once it matches
    // the OS accent the effect must go quiet - no re-entrant write / render loop.
    h.settings = { accentSource: 'system', accentColor: '#0000ff' };
    rerender(<SystemAccentSync />);
    expect(h.update).toHaveBeenCalledTimes(1);
  });

  it('does not write when the reloaded accent already matches the OS accent', () => {
    h.settings = { accentSource: 'system', accentColor: '#0000ff' };
    const { rerender } = render(<SystemAccentSync />);
    act(() => h.accentCb!('#0000ff'));

    // Switching to a profile whose stored accent is already the OS accent.
    h.settings = { accentSource: 'system', accentColor: '#0000ff' };
    rerender(<SystemAccentSync />);

    expect(h.update).not.toHaveBeenCalled();
  });

  it('applies the host OS accent fetched from the service when there is no native shell', async () => {
    // Linux dashboard / plain browser: no shell answers the request, so the
    // accent comes from the service (which read the XDG portal).
    h.requestSystemAccent.mockReturnValue(false);
    h.fetchSystemAccent.mockResolvedValue('#569fcc');
    h.settings = { accentSource: 'system', accentColor: '#0000ff' };

    await act(async () => { render(<SystemAccentSync />); });

    expect(h.fetchSystemAccent).toHaveBeenCalled();
    expect(h.update).toHaveBeenCalledWith({ accentColor: '#569fcc' });
  });

  it('applies a live OS accent pushed over the WebSocket (Linux real-time)', () => {
    h.settings = { accentSource: 'system', accentColor: '#0000ff' };
    render(<SystemAccentSync />);

    // The Linux service pushes a new accent on the system/accent topic.
    act(() => h.topicCb!({ hex: '#875aa4' }));

    expect(h.update).toHaveBeenCalledWith({ accentColor: '#875aa4' });
  });

  it('does not write the OS accent before the server source is known', () => {
    // A fresh window seeds accentSource='system' from a localStorage default
    // before hydrate; writing the OS accent here would clobber the real accent.
    h.accentSourceKnown = false;
    h.settings = { accentSource: 'system', accentColor: '#0000ff' };
    const { rerender } = render(<SystemAccentSync />);

    act(() => h.accentCb!('#875aa4'));
    expect(h.update).not.toHaveBeenCalled();

    // Once known (server said this really is 'system'), the held OS accent applies.
    h.accentSourceKnown = true;
    rerender(<SystemAccentSync />);
    expect(h.update).toHaveBeenCalledWith({ accentColor: '#875aa4' });
  });

  // A defaults-only window (second dashboard window, panel, overlay) hydrates
  // against a server with no stored source and keeps the 'system' default; the
  // hook reports the source as unknown, so the custom accent is left alone.
  it('does not write the OS accent in a defaults-only window whose source is unknown', () => {
    h.accentSourceKnown = false;
    h.settings = { accentSource: 'system', accentColor: '#112233' };
    render(<SystemAccentSync />);

    act(() => h.accentCb!('#875aa4'));
    act(() => h.topicCb!({ hex: '#569fcc' }));

    expect(h.update).not.toHaveBeenCalled();
  });

  it('ignores a live WS accent when the source is custom', () => {
    h.settings = { accentSource: 'custom', accentColor: '#112233' };
    render(<SystemAccentSync />);

    act(() => h.topicCb!({ hex: '#875aa4' }));

    expect(h.update).not.toHaveBeenCalled();
  });

  it('ignores the fetched accent when the source is custom', async () => {
    h.requestSystemAccent.mockReturnValue(false);
    h.fetchSystemAccent.mockResolvedValue('#569fcc');
    h.settings = { accentSource: 'custom', accentColor: '#112233' };

    await act(async () => { render(<SystemAccentSync />); });

    expect(h.update).not.toHaveBeenCalled();
  });

  it('leaves a custom accent untouched on profile switch', () => {
    h.settings = { accentSource: 'custom', accentColor: '#112233' };
    const { rerender } = render(<SystemAccentSync />);
    act(() => h.accentCb!('#0000ff'));

    h.settings = { accentSource: 'custom', accentColor: '#445566' };
    rerender(<SystemAccentSync />);

    expect(h.update).not.toHaveBeenCalled();
  });
});
