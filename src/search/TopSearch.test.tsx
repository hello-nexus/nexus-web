import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TopSearch } from './TopSearch';
import { CommandPaletteProvider } from './CommandPaletteProvider';
import { fetchWingmanStatus, askWingman, type WingmanStatus, type WingmanExchange, type WingmanAskResult } from '../api/wingman';
import { buildEntries } from './providers';
import { emitRadialBloomFromElement } from '../lib/backgroundEffects';
import type { SearchEntry } from './types';
import styles from './TopSearch.module.scss';

vi.mock('../lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) => {
      let text = key;
      if (params) for (const [k, v] of Object.entries(params)) text += ` ${k}=${v}`;
      return text;
    },
  }),
}));

vi.mock('../api/wingman', () => ({
  fetchWingmanStatus: vi.fn(),
  askWingman: vi.fn(),
}));

const hint = vi.hoisted(() => ({ dismissed: false as boolean | null, dismiss: vi.fn() }));
vi.mock('../hooks/useOnboardingHint', () => ({
  useOnboardingHint: () => ({ dismissed: hint.dismissed, dismiss: hint.dismiss }),
}));

vi.mock('../hooks/useUiSettings', () => ({
  useUiSettings: () => ({ settings: {}, update: vi.fn() }),
}));

vi.mock('../hooks/useUnifiedDevices', () => ({
  useUnifiedDevices: () => ({ unified: [] }),
}));

vi.mock('../hooks/useProfiles', () => ({
  useProfiles: () => ({ profiles: [], activeId: 'default', switchProfile: vi.fn() }),
}));

vi.mock('./usePanelToggles', () => ({
  usePanelToggles: () => ({ remoteEnabled: false, relayEnabled: false, wifiEnabled: false }),
}));

vi.mock('./useSearchLiveState', () => ({
  useSearchLiveState: () => ({
    musicReactive: null, telemetry: null, tracking: null, globalBrightness: null,
    lightingDevices: null, smartLights: null, obs: null, discord: null, cloud: null, volume: null,
  }),
}));

vi.mock('../widgets/marketplaceRegistry', () => ({
  subscribeMarketplaceRegistry: () => () => {},
}));

// No registry entries by default - isolates every test to the AI-synthesized
// entry (and the calc/param ones, which don't match these free-text queries).
// Individual tests override the return value to add a real matching entry.
vi.mock('./providers', () => ({
  buildEntries: vi.fn(),
}));

vi.mock('./helloGreetingStore', () => ({
  dismissHelloGreeting: () => {},
  useHelloGreetingPending: () => null,
}));

vi.mock('../lib/backgroundEffects', () => ({
  emitRadialBloomFromElement: vi.fn(),
}));

// Build flavour under test; vitest's DEV env makes the real const always true.
const build = vi.hoisted(() => ({ devTools: true }));
vi.mock('../lib/devTools', () => ({ get DEV_TOOLS() { return build.devTools; } }));

function makeStatus(overrides: Partial<WingmanStatus> = {}): WingmanStatus {
  return {
    available: false,
    busy: false,
    provider: 'local',
    model: 'qwen',
    effort: 'medium',
    providers: [],
    ...overrides,
  };
}

function makeExchange(overrides: Partial<WingmanExchange> = {}): WingmanExchange {
  return {
    id: 'ex-1',
    ts: '2026-11-04T10:00:00Z',
    question: 'q',
    answer: 'Done.',
    provider: 'local',
    model: 'qwen',
    effort: 'medium',
    actions: [],
    usage: null,
    error: null,
    durationMs: 1200,
    ...overrides,
  };
}

const ok = (overrides: Partial<WingmanExchange> = {}): WingmanAskResult => ({ kind: 'ok', exchange: makeExchange(overrides) });

const READY_STATUS = makeStatus({ available: true });

function renderSearch(navigate = vi.fn()) {
  render(
    <CommandPaletteProvider navigate={navigate} onPairPhone={vi.fn()}>
      <TopSearch pageTitle="Dashboard" online platform="windows" />
    </CommandPaletteProvider>,
  );
}

function openPalette() {
  fireEvent.click(screen.getByRole('button', { name: 'search.placeholder' }));
  return screen.getByRole('combobox');
}

beforeEach(() => {
  vi.clearAllMocks();
  build.devTools = true;
  hint.dismissed = false;
  vi.mocked(buildEntries).mockReturnValue([]);
});

describe('TopSearch - AI assistant entry', () => {
  it('never asks the assistant in a release build: no status fetch, no ask entry, no glow', async () => {
    build.devTools = false;
    vi.mocked(fetchWingmanStatus).mockResolvedValue(READY_STATUS);
    renderSearch();
    const input = openPalette();

    fireEvent.change(input, { target: { value: 'how do I change my rgb colors' } });
    expect(await screen.findByText('search.noresults query=how do I change my rgb colors')).toBeInTheDocument();

    expect(fetchWingmanStatus).not.toHaveBeenCalled();
    expect(screen.queryByText('search.ai.ask.title')).not.toBeInTheDocument();
    expect(input.closest(`.${styles.pill}`)?.className).not.toContain(styles.pillAi);
  });

  it('offers the ask entry once the assistant reports a ready runtime + active installed model', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(READY_STATUS);
    renderSearch();
    const input = openPalette();

    fireEvent.change(input, { target: { value: 'how do I change my rgb colors' } });
    expect(await screen.findByText('search.ai.ask.title')).toBeInTheDocument();
  });

  it('does not offer the ask entry, and does not glow, when the assistant is not usable', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus({ available: false }));
    renderSearch();
    const input = openPalette();

    await waitFor(() => expect(fetchWingmanStatus).toHaveBeenCalled());
    fireEvent.change(input, { target: { value: 'how do I change my rgb colors' } });

    expect(screen.queryByText('search.ai.ask.title')).not.toBeInTheDocument();
    expect(input.closest(`.${styles.pill}`)?.className).not.toContain(styles.pillAi);
  });

  it('offers the ask entry for any typed text, including one character, and never alters what was typed', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(READY_STATUS);
    renderSearch();
    const input = openPalette();
    await waitFor(() => expect(fetchWingmanStatus).toHaveBeenCalled());

    fireEvent.change(input, { target: { value: 'h' } });
    expect(await screen.findByText('search.ai.ask.title')).toBeInTheDocument();

    const free = 'turn my fans up, what is my gpu temp? 12 + 5 / "x"';
    fireEvent.change(input, { target: { value: free } });
    expect(input).toHaveValue(free);
    expect(screen.getByText('search.ai.ask.title')).toBeInTheDocument();
  });

  it('keeps the ask entry beside a calculation: Enter still copies the result, ArrowUp then Enter asks Wingman', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(READY_STATUS);
    vi.mocked(askWingman).mockResolvedValue(ok());
    renderSearch();
    const input = openPalette();

    fireEvent.change(input, { target: { value: '12+5' } });
    await screen.findByText('search.ai.ask.title');
    await waitFor(() => {
      expect(screen.getByText('17').closest('[role="option"]')).toHaveAttribute('aria-selected', 'true');
    });

    fireEvent.keyDown(input, { key: 'ArrowUp' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(askWingman).toHaveBeenCalledWith('12+5');
  });

  it('adds the glow modifier class to the pill once usable, independent of the typed query', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(READY_STATUS);
    renderSearch();
    const input = openPalette();

    await waitFor(() => expect(input.closest(`.${styles.pill}`)?.className).toContain(styles.pillAi));
  });

  it('submits the ask entry on Enter, shows a loading state, then renders the answer, its actions and the open-page button', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(READY_STATUS);
    let resolveQuery!: (v: WingmanAskResult) => void;
    vi.mocked(askWingman).mockImplementation(() => new Promise((resolve) => { resolveQuery = resolve; }));
    renderSearch();
    const input = openPalette();

    fireEvent.change(input, { target: { value: 'turn my lighting off' } });
    await screen.findByText('search.ai.ask.title');
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(askWingman).toHaveBeenCalledWith('turn my lighting off');
    expect(await screen.findByText('search.ai.thinking')).toBeInTheDocument();
    // The input keeps its text while the query is in flight.
    expect(input).toHaveValue('turn my lighting off');

    resolveQuery(ok({
      answer: 'Lighting is now off.',
      actions: [{ tool: 'set_lighting_mode', args: {}, ok: true, summary: 'Lighting off', ts: '2026-11-04T10:00:01Z' }],
    }));

    expect(await screen.findByText('Lighting is now off.')).toBeInTheDocument();
    expect(screen.getByText('set_lighting_mode')).toBeInTheDocument();
    expect(screen.getByText('Lighting off')).toBeInTheDocument();
    expect(screen.getByText('wingman.openPage')).toBeInTheDocument();
    expect(screen.queryByText('search.ai.thinking')).not.toBeInTheDocument();
  });

  it('shows an error line when the query fails', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(READY_STATUS);
    vi.mocked(askWingman).mockResolvedValue({ kind: 'error' });
    renderSearch();
    const input = openPalette();

    fireEvent.change(input, { target: { value: 'do something' } });
    await screen.findByText('search.ai.ask.title');
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(await screen.findByText('search.ai.error')).toBeInTheDocument();
  });

  it('recovers to the error state when the query request rejects, instead of staying stuck loading', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(READY_STATUS);
    vi.mocked(askWingman).mockRejectedValue(new Error('bad response'));
    renderSearch();
    const input = openPalette();

    fireEvent.change(input, { target: { value: 'do something' } });
    await screen.findByText('search.ai.ask.title');
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(await screen.findByText('search.ai.error')).toBeInTheDocument();
    expect(screen.queryByText('search.ai.thinking')).not.toBeInTheDocument();
  });

  it('ignores a second Enter while a query is already in flight', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(READY_STATUS);
    vi.mocked(askWingman).mockImplementation(() => new Promise(() => {}));
    renderSearch();
    const input = openPalette();

    fireEvent.change(input, { target: { value: 'do something' } });
    await screen.findByText('search.ai.ask.title');
    fireEvent.keyDown(input, { key: 'Enter' });
    await screen.findByText('search.ai.thinking');
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(askWingman).toHaveBeenCalledTimes(1);
  });

  it('editing the query after an answer drops the answer but keeps the normal results', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(READY_STATUS);
    vi.mocked(askWingman).mockResolvedValue(ok());
    renderSearch();
    const input = openPalette();

    fireEvent.change(input, { target: { value: 'do something' } });
    await screen.findByText('search.ai.ask.title');
    fireEvent.keyDown(input, { key: 'Enter' });
    await screen.findByText('Done.');

    fireEvent.change(input, { target: { value: 'do something else' } });
    expect(screen.queryByText('Done.')).not.toBeInTheDocument();
  });
});

describe('TopSearch - Wingman answer panel', () => {
  it('keeps the normal results visible beneath the answer and opens the Wingman page from the button', async () => {
    const realEntry: SearchEntry = { id: 'nav:lighting', title: 'Lighting', kind: 'navigate', run: vi.fn() };
    vi.mocked(buildEntries).mockReturnValue([realEntry]);
    vi.mocked(fetchWingmanStatus).mockResolvedValue(READY_STATUS);
    vi.mocked(askWingman).mockResolvedValue(ok({ answer: '**Done** with `lighting`.' }));
    const navigate = vi.fn();
    renderSearch(navigate);
    const input = openPalette();

    fireEvent.change(input, { target: { value: 'lighting' } });
    await screen.findByText('search.ai.ask.title');
    fireEvent.click(screen.getByText('search.ai.ask.title'));

    expect(await screen.findByText('Done')).toBeInTheDocument();
    expect(screen.getByText('lighting', { selector: 'code' })).toBeInTheDocument();
    expect(screen.getByText('Lighting')).toBeInTheDocument();

    fireEvent.click(screen.getByText('wingman.openPage'));
    expect(navigate).toHaveBeenCalledWith('system', 'wingman', null);
  });

  it('shows the busy message when the service is already answering another ask', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(READY_STATUS);
    vi.mocked(askWingman).mockResolvedValue({ kind: 'busy' });
    renderSearch();
    const input = openPalette();

    fireEvent.change(input, { target: { value: 'do something' } });
    await screen.findByText('search.ai.ask.title');
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(await screen.findByText('wingman.busy')).toBeInTheDocument();
  });

  it('renders markdown as text nodes: raw HTML in an answer is never injected', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(READY_STATUS);
    vi.mocked(askWingman).mockResolvedValue(ok({ answer: '<img src=x onerror=alert(1)>' }));
    renderSearch();
    const input = openPalette();

    fireEvent.change(input, { target: { value: 'do something' } });
    await screen.findByText('search.ai.ask.title');
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(await screen.findByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
  });
});

describe('TopSearch - Wingman banner', () => {
  it('shows while Wingman is not set up and the hint is open; clicking its body opens the page and counts as engaging (dismisses)', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus({ available: false }));
    const navigate = vi.fn();
    renderSearch(navigate);
    openPalette();

    fireEvent.click(await screen.findByText('wingman.banner.tagline'));
    expect(navigate).toHaveBeenCalledWith('system', 'wingman', null);
    expect(hint.dismiss).toHaveBeenCalledTimes(1);
  });

  it('dismisses through the onboarding hint from the X without opening the page', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus({ available: false }));
    const navigate = vi.fn();
    renderSearch(navigate);
    openPalette();

    fireEvent.click(await screen.findByRole('button', { name: 'wingman.banner.dismiss' }));
    expect(hint.dismiss).toHaveBeenCalledTimes(1);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('stays hidden once dismissed', async () => {
    hint.dismissed = true;
    vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus({ available: false }));
    renderSearch();
    openPalette();
    await waitFor(() => expect(fetchWingmanStatus).toHaveBeenCalled());

    expect(screen.queryByText('wingman.banner.tagline')).not.toBeInTheDocument();
  });

  it('is hidden once Wingman is set up', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(READY_STATUS);
    renderSearch();
    openPalette();
    await waitFor(() => expect(fetchWingmanStatus).toHaveBeenCalled());

    expect(screen.queryByText('wingman.banner.tagline')).not.toBeInTheDocument();
  });

  it('never shows in a release build', async () => {
    build.devTools = false;
    vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus({ available: false }));
    renderSearch();
    openPalette();

    expect(screen.queryByText('wingman.banner.tagline')).not.toBeInTheDocument();
  });
});

describe('TopSearch - AI ask default highlight', () => {
  it('keeps the ask entry visible but defaults to the first real match, so Enter navigates instead of asking', async () => {
    const run = vi.fn();
    const realEntry: SearchEntry = { id: 'nav:lighting', title: 'Lighting', kind: 'navigate', run };
    vi.mocked(buildEntries).mockReturnValue([realEntry]);
    vi.mocked(fetchWingmanStatus).mockResolvedValue(READY_STATUS);
    renderSearch();
    const input = openPalette();

    fireEvent.change(input, { target: { value: 'lighting' } });
    await screen.findByText('search.ai.ask.title');
    // The ask entry appears the instant `usable` flips true, one render
    // before the default-active effect catches up to the now-shifted index -
    // wait for that settle rather than asserting on the transient frame.
    await waitFor(() => {
      const realRow = screen.getByText('Lighting').closest('[role="option"]');
      expect(realRow).toHaveAttribute('aria-selected', 'true');
    });
    const askRow = screen.getByText('search.ai.ask.title').closest('[role="option"]');
    expect(askRow).toHaveAttribute('aria-selected', 'false');

    fireEvent.keyDown(input, { key: 'Enter' });

    expect(run).toHaveBeenCalledTimes(1);
    expect(askWingman).not.toHaveBeenCalled();
  });

  it('still lets arrowing to the ask row and pressing Enter submit the assistant query', async () => {
    const run = vi.fn();
    const realEntry: SearchEntry = { id: 'nav:lighting', title: 'Lighting', kind: 'navigate', run };
    vi.mocked(buildEntries).mockReturnValue([realEntry]);
    vi.mocked(fetchWingmanStatus).mockResolvedValue(READY_STATUS);
    vi.mocked(askWingman).mockResolvedValue(ok());
    renderSearch();
    const input = openPalette();

    fireEvent.change(input, { target: { value: 'lighting' } });
    await screen.findByText('search.ai.ask.title');
    await waitFor(() => {
      const realRow = screen.getByText('Lighting').closest('[role="option"]');
      expect(realRow).toHaveAttribute('aria-selected', 'true');
    });

    fireEvent.keyDown(input, { key: 'ArrowUp' });
    const askRow = screen.getByText('search.ai.ask.title').closest('[role="option"]');
    expect(askRow).toHaveAttribute('aria-selected', 'true');

    fireEvent.keyDown(input, { key: 'Enter' });

    expect(askWingman).toHaveBeenCalledWith('lighting');
    expect(run).not.toHaveBeenCalled();
  });

  it('defaults to the ask entry, so Enter asks the assistant, when there is no real match', async () => {
    vi.mocked(buildEntries).mockReturnValue([]);
    vi.mocked(fetchWingmanStatus).mockResolvedValue(READY_STATUS);
    vi.mocked(askWingman).mockResolvedValue(ok());
    renderSearch();
    const input = openPalette();

    fireEvent.change(input, { target: { value: 'how do rgb effects work' } });
    await screen.findByText('search.ai.ask.title');
    const askRow = screen.getByText('search.ai.ask.title').closest('[role="option"]');
    expect(askRow).toHaveAttribute('aria-selected', 'true');

    fireEvent.keyDown(input, { key: 'Enter' });

    expect(askWingman).toHaveBeenCalledWith('how do rgb effects work');
  });
});

describe('TopSearch - radial bloom', () => {
  beforeEach(() => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus());
  });

  it('blooms when an action entry is selected', async () => {
    const run = vi.fn();
    vi.mocked(buildEntries).mockReturnValue([
      { id: 'action:dark', title: 'Dark theme', kind: 'action', run },
    ]);
    renderSearch();
    const input = openPalette();

    fireEvent.change(input, { target: { value: 'dark theme' } });
    await screen.findByText('Dark theme');
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(run).toHaveBeenCalledTimes(1);
    expect(emitRadialBloomFromElement).toHaveBeenCalledTimes(1);
  });

  it('does not bloom when a navigate entry is selected - opening commits nothing', async () => {
    const run = vi.fn();
    vi.mocked(buildEntries).mockReturnValue([
      { id: 'nav:lighting', title: 'Lighting', kind: 'navigate', run },
    ]);
    renderSearch();
    const input = openPalette();

    fireEvent.change(input, { target: { value: 'lighting' } });
    await screen.findByText('Lighting');
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(run).toHaveBeenCalledTimes(1);
    expect(emitRadialBloomFromElement).not.toHaveBeenCalled();
  });
});
