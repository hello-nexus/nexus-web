import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { getWingmanActivity } from '../lib/wingmanActivity';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TopSearch } from './TopSearch';
import { CommandPaletteProvider } from './CommandPaletteProvider';
import { fetchWingmanStatus, askWingman, cancelWingmanAsk, type WingmanStatus, type WingmanExchange, type WingmanAskResult } from '../api/wingman';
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
  cancelWingmanAsk: vi.fn(),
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

const profilesResult = vi.hoisted(() => ({
  value: { profiles: [] as { id: string; name: string }[], activeId: 'default', libraryDecisionAccountId: null as string | null, switchProfile: () => undefined },
}));
vi.mock('../hooks/useProfiles', () => ({
  useProfiles: () => profilesResult.value,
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
vi.mock('../lib/wingmanBuild', () => ({ get WINGMAN_BUILD() { return build.devTools; } }));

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
    <CommandPaletteProvider navigate={navigate}>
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
  profilesResult.value = { profiles: [], activeId: 'default', libraryDecisionAccountId: null, switchProfile: () => undefined };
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
    expect(askWingman).toHaveBeenCalledWith('12+5', expect.any(String));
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

    expect(askWingman).toHaveBeenCalledWith('turn my lighting off', expect.any(String));
    expect(await screen.findByText(/wingman\.usage\.duration/)).toBeInTheDocument();
    // The field empties once the query is sent.
    expect(input).toHaveValue('');

    resolveQuery(ok({
      question: 'turn my lighting off',
      answer: 'Lighting is now off.',
      actions: [
        { tool: 'get_lighting_state', args: { raw: 1 }, ok: true, summary: '', ts: '2026-11-04T10:00:00Z' },
        { tool: 'stop_lighting', args: {}, ok: true, summary: '', ts: '2026-11-04T10:00:01Z' },
      ],
    }));

    expect(await screen.findByText('Lighting is now off.')).toBeInTheDocument();
    expect(screen.getByText('turn my lighting off', { selector: 'p' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /wingman\.actions\.count/ })).toHaveTextContent('count=1');
    expect(screen.queryByText('get_lighting_state')).not.toBeInTheDocument();
    expect(screen.queryByText(/raw/)).not.toBeInTheDocument();
    expect(screen.getByText('wingman.openPage')).toBeInTheDocument();
  });

  it('offers Stop while asking and shows a muted note for a stopped exchange', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(READY_STATUS);
    let resolveQuery!: (v: WingmanAskResult) => void;
    vi.mocked(askWingman).mockImplementation(() => new Promise((resolve) => { resolveQuery = resolve; }));
    vi.mocked(cancelWingmanAsk).mockResolvedValue(true);
    renderSearch();
    const input = openPalette();

    fireEvent.change(input, { target: { value: 'dim it' } });
    await screen.findByText('search.ai.ask.title');
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('button', { name: 'wingman.input.stop' }));
    expect(cancelWingmanAsk).toHaveBeenCalledTimes(1);
    const sentId = vi.mocked(askWingman).mock.calls[0][1];
    expect(sentId).toEqual(expect.any(String));
    expect(cancelWingmanAsk).toHaveBeenCalledWith(sentId);

    resolveQuery(ok({ question: 'dim it', answer: '', stopped: true }));
    expect(await screen.findByText('wingman.stopped')).toBeInTheDocument();
  });

  it('replaces the ask row with a non-option progress card while running, with the dropdown open and the field empty', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(READY_STATUS);
    vi.mocked(askWingman).mockImplementation(() => new Promise(() => {}));
    renderSearch();
    const input = openPalette();

    fireEvent.change(input, { target: { value: 'make the devices red' } });
    await screen.findByText('search.ai.ask.title');
    fireEvent.keyDown(input, { key: 'Enter' });

    const card = await screen.findByRole('region', { name: 'wingman.title' });
    expect(input).toHaveValue('');
    expect(card).toHaveTextContent('make the devices red');
    expect(screen.queryByText('search.ai.ask.title')).not.toBeInTheDocument();
    expect(screen.queryByRole('option')).not.toBeInTheDocument();
    expect(card.closest('[role="listbox"]')).toBeNull();
    expect(within(card).getAllByRole('button').map((b) => b.textContent)).toEqual(['wingman.openPage', 'wingman.input.stop']);
    // Enter on the empty field has nothing to run and does not ask again.
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(askWingman).toHaveBeenCalledTimes(1);
  });

  it('opens the Wingman page while the ask runs, without sending it again', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(READY_STATUS);
    let resolveQuery!: (v: WingmanAskResult) => void;
    vi.mocked(askWingman).mockImplementation(() => new Promise((resolve) => { resolveQuery = resolve; }));
    const navigate = vi.fn();
    const activeBefore = getWingmanActivity().active;
    renderSearch(navigate);
    const input = openPalette();
    fireEvent.change(input, { target: { value: 'free some RAM' } });
    await screen.findByText('search.ai.ask.title');
    fireEvent.keyDown(input, { key: 'Enter' });
    const card = await screen.findByRole('region', { name: 'wingman.title' });

    fireEvent.click(within(card).getByRole('button', { name: 'wingman.openPage' }));

    expect(navigate).toHaveBeenCalledWith('system', 'wingman', 'chat');
    expect(askWingman).toHaveBeenCalledTimes(1);
    expect(cancelWingmanAsk).not.toHaveBeenCalled();
    // Opening the page neither re-sends nor aborts: the one request finishes into the shared activity the page watches.
    await act(async () => { resolveQuery(ok({ answer: 'Closed two apps.' })); });
    expect(askWingman).toHaveBeenCalledTimes(1);
    expect(getWingmanActivity().active).toBe(activeBefore);
  });

  it('keeps an over-long query in the field instead of clearing it', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(READY_STATUS);
    renderSearch();
    const input = openPalette();
    const long = 'x'.repeat(5000);

    fireEvent.change(input, { target: { value: long } });
    await screen.findByText('search.ai.ask.title');
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(await screen.findByText('wingman.error.tooLong')).toBeInTheDocument();
    expect(input).toHaveValue(long);
  });

  it('Stop on an ask started elsewhere cancels the id the status reports', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus({ available: true, pending: { id: 'from-page', question: 'other', startedAt: '2026-11-04T10:00:00Z' } }));
    vi.mocked(cancelWingmanAsk).mockResolvedValue(true);
    renderSearch();
    openPalette();

    fireEvent.click(await screen.findByRole('button', { name: 'wingman.input.stop' }));

    expect(cancelWingmanAsk).toHaveBeenCalledWith('from-page');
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
    await screen.findByText(/wingman\.usage\.duration/);
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(askWingman).toHaveBeenCalledTimes(1);
  });

  it('typing after an answer collapses it out of the way and brings the ask row back', async () => {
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
    expect(screen.getByText('search.ai.ask.title')).toBeInTheDocument();
  });
});

describe('TopSearch - Wingman answer panel', () => {
  it('clears the field when the answer lands, shows the question as a header and a follow-up placeholder, and opens the page from the button', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(READY_STATUS);
    vi.mocked(askWingman).mockResolvedValue(ok({ question: 'more yellow', answer: '**Done** with `lighting`.' }));
    const navigate = vi.fn();
    renderSearch(navigate);
    const input = openPalette();
    expect(input).toHaveAttribute('placeholder', 'search.placeholder');

    fireEvent.change(input, { target: { value: 'more yellow' } });
    await screen.findByText('search.ai.ask.title');
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(await screen.findByText('Done')).toBeInTheDocument();
    expect(screen.getByText('lighting', { selector: 'code' })).toBeInTheDocument();
    expect(screen.getByText('more yellow', { selector: 'p' })).toBeInTheDocument();
    expect(screen.getByText('more yellow', { selector: 'p' })).toHaveClass('selectable');
    expect(screen.getByText('Done').closest('div')).toHaveClass('selectable');
    expect(input).toHaveValue('');
    expect(input).toHaveAttribute('placeholder', 'search.ai.followUp');

    fireEvent.click(screen.getByText('wingman.openPage'));
    expect(navigate).toHaveBeenCalledWith('system', 'wingman', 'chat');
  });

  it('keeps the last answer when the user types again: normal results and the ask row return, the answer collapses to one line that expands on click', async () => {
    const realEntry: SearchEntry = { id: 'nav:lighting', title: 'Lighting', kind: 'navigate', run: vi.fn() };
    vi.mocked(buildEntries).mockReturnValue([realEntry]);
    vi.mocked(fetchWingmanStatus).mockResolvedValue(READY_STATUS);
    vi.mocked(askWingman).mockResolvedValue(ok({ question: 'more yellow', answer: 'Yellow it is.' }));
    renderSearch();
    const input = openPalette();
    fireEvent.change(input, { target: { value: 'more yellow' } });
    await screen.findByText('search.ai.ask.title');
    fireEvent.keyDown(input, { key: 'Enter' });
    await screen.findByText('Yellow it is.');

    fireEvent.change(input, { target: { value: 'lighting' } });

    expect(screen.getByText('Lighting')).toBeInTheDocument();
    expect(screen.getByText('search.ai.ask.title')).toBeInTheDocument();
    expect(screen.queryByText('Yellow it is.')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('more yellow'));
    expect(screen.getByText('Yellow it is.')).toBeInTheDocument();
  });

  it('still shows the last answer, with the follow-up placeholder, when the search is closed and reopened before typing', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(READY_STATUS);
    vi.mocked(askWingman).mockResolvedValue(ok({ question: 'more yellow', answer: 'Yellow it is.' }));
    renderSearch();
    const input = openPalette();
    fireEvent.change(input, { target: { value: 'more yellow' } });
    await screen.findByText('search.ai.ask.title');
    fireEvent.keyDown(input, { key: 'Enter' });
    await screen.findByText('Yellow it is.');

    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByText('Yellow it is.')).not.toBeInTheDocument();
    const reopened = openPalette();

    expect(await screen.findByText('Yellow it is.')).toBeInTheDocument();
    expect(reopened).toHaveValue('');
    expect(reopened).toHaveAttribute('placeholder', 'search.ai.followUp');
  });

  it('sends a tapped option prompt as the next ask and clears the field', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(READY_STATUS);
    vi.mocked(askWingman)
      .mockResolvedValueOnce(ok({ question: 'more yellow', answer: 'Yellow it is.', options: [{ label: 'Even brighter', prompt: 'make it brighter' }] }))
      .mockResolvedValueOnce(ok({ question: 'make it brighter', answer: 'Brighter now.' }));
    renderSearch();
    const input = openPalette();
    fireEvent.change(input, { target: { value: 'more yellow' } });
    await screen.findByText('search.ai.ask.title');
    fireEvent.keyDown(input, { key: 'Enter' });

    fireEvent.click(await screen.findByRole('button', { name: 'Even brighter' }));

    expect(await screen.findByText('Brighter now.')).toBeInTheDocument();
    expect(askWingman).toHaveBeenLastCalledWith('make it brighter', expect.any(String));
    expect(input).toHaveValue('');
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

  it('clears the busy message when the user types again', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(READY_STATUS);
    vi.mocked(askWingman).mockResolvedValue({ kind: 'busy' });
    renderSearch();
    const input = openPalette();

    fireEvent.change(input, { target: { value: 'do something' } });
    await screen.findByText('search.ai.ask.title');
    fireEvent.keyDown(input, { key: 'Enter' });
    await screen.findByText('wingman.busy');

    fireEvent.change(input, { target: { value: 'do something else' } });
    expect(screen.queryByText('wingman.busy')).not.toBeInTheDocument();
  });

  it('clears the error message when the user types again', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(READY_STATUS);
    vi.mocked(askWingman).mockResolvedValue({ kind: 'error' });
    renderSearch();
    const input = openPalette();

    fireEvent.change(input, { target: { value: 'do something' } });
    await screen.findByText('search.ai.ask.title');
    fireEvent.keyDown(input, { key: 'Enter' });
    await screen.findByText('search.ai.error');

    fireEvent.change(input, { target: { value: 'do something else' } });
    expect(screen.queryByText('search.ai.error')).not.toBeInTheDocument();
  });

  it('clears a stale error when search is closed and reopened', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(READY_STATUS);
    vi.mocked(askWingman).mockResolvedValue({ kind: 'error' });
    renderSearch();
    const input = openPalette();

    fireEvent.change(input, { target: { value: 'do something' } });
    await screen.findByText('search.ai.ask.title');
    fireEvent.keyDown(input, { key: 'Enter' });
    await screen.findByText('search.ai.error');

    fireEvent.keyDown(input, { key: 'Escape' });
    openPalette();
    expect(screen.queryByText('search.ai.error')).not.toBeInTheDocument();
  });

  it('shows the busy message on Enter while another surface has an ask pending', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus({ available: true, pending: { question: 'other', startedAt: '2026-11-04T10:00:00Z' } }));
    vi.mocked(askWingman).mockResolvedValue({ kind: 'busy' });
    renderSearch();
    const input = openPalette();

    fireEvent.change(input, { target: { value: 'do something' } });
    await screen.findByText('search.ai.ask.title');
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(await screen.findByText('wingman.busy')).toBeInTheDocument();
  });

  it('drops aria-controls and reports collapsed while the answer replaces the listbox', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(READY_STATUS);
    vi.mocked(askWingman).mockResolvedValue(ok());
    renderSearch();
    const input = openPalette();
    expect(input).toHaveAttribute('aria-controls', 'top-search-list');
    expect(input).toHaveAttribute('aria-expanded', 'true');

    fireEvent.change(input, { target: { value: 'do something' } });
    await screen.findByText('search.ai.ask.title');
    fireEvent.keyDown(input, { key: 'Enter' });
    await screen.findByText('Done.');

    expect(input).not.toHaveAttribute('aria-controls');
    expect(input).toHaveAttribute('aria-expanded', 'false');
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
    expect(navigate).toHaveBeenCalledWith('system', 'wingman', 'chat');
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

    expect(askWingman).toHaveBeenCalledWith('lighting', expect.any(String));
    expect(run).not.toHaveBeenCalled();
  });

  it('defaults to the ask entry while following up on an answer, even when the text matches a real entry', async () => {
    const run = vi.fn();
    const realEntry: SearchEntry = { id: 'nav:lighting', title: 'Lighting', kind: 'navigate', run };
    vi.mocked(buildEntries).mockReturnValue([realEntry]);
    vi.mocked(fetchWingmanStatus).mockResolvedValue(READY_STATUS);
    vi.mocked(askWingman).mockResolvedValue(ok());
    renderSearch();
    const input = openPalette();

    fireEvent.change(input, { target: { value: 'how do rgb effects work' } });
    await screen.findByText('search.ai.ask.title');
    fireEvent.keyDown(input, { key: 'Enter' });
    await screen.findByText('Done.');
    vi.mocked(askWingman).mockClear();

    fireEvent.change(input, { target: { value: 'lighting' } });
    await waitFor(() => {
      const askRow = screen.getByText('search.ai.ask.title').closest('[role="option"]');
      expect(askRow).toHaveAttribute('aria-selected', 'true');
    });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(askWingman).toHaveBeenCalledWith('lighting', expect.any(String));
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

    expect(askWingman).toHaveBeenCalledWith('how do rgb effects work', expect.any(String));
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

describe('TopSearch - profiles of another account', () => {
  const lastProfilesOffered = () => {
    const calls = vi.mocked(buildEntries).mock.calls;
    return calls[calls.length - 1]?.[0].profiles;
  };

  it('offers the profiles the service lists', () => {
    profilesResult.value = { ...profilesResult.value, profiles: [{ id: 'p1', name: 'Richmond' }] };
    renderSearch();
    openPalette();
    expect(lastProfilesOffered()).toEqual([{ id: 'p1', name: 'Richmond' }]);
  });

  it('offers none while the signed-in account has yet to decide about them', () => {
    profilesResult.value = { ...profilesResult.value, profiles: [{ id: 'p1', name: 'Richmond' }], libraryDecisionAccountId: 'acct-a' };
    renderSearch();
    openPalette();
    expect(lastProfilesOffered()).toEqual([]);
  });
});
