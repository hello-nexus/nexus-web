import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WingmanPage } from './WingmanPage';
import { wingmanAskFinished, wingmanAskStarted } from '../../../lib/wingmanActivity';
import {
  askWingman, clearWingmanStream, fetchWingmanStatus, fetchWingmanStream, postWingmanConfig,
  type WingmanExchange, type WingmanStatus,
} from '../../../api/wingman';

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) => {
      let text = key;
      if (params) for (const [k, v] of Object.entries(params)) text += ` ${k}=${v}`;
      return text;
    },
  }),
}));

vi.mock('../../../api/wingman', () => ({
  STREAM_PAGE_SIZE: 50,
  fetchWingmanStatus: vi.fn(),
  postWingmanConfig: vi.fn(),
  fetchWingmanStream: vi.fn(),
  askWingman: vi.fn(),
  clearWingmanStream: vi.fn(),
}));

vi.mock('./WingmanSetup', () => ({
  WingmanSetup: () => <div>setup-screen</div>,
}));

vi.mock('../ServiceRequired', () => ({ ServiceRequired: () => <div>service-required</div> }));

function makeStatus(overrides: Partial<WingmanStatus> = {}): WingmanStatus {
  return {
    available: true,
    busy: false,
    provider: 'anthropic',
    model: 'm1',
    effort: 'medium',
    providers: [{ id: 'anthropic', label: 'Anthropic', available: true, models: [{ id: 'm1', label: 'Model 1' }] }],
    ...overrides,
  };
}

function makeExchange(id: string, overrides: Partial<WingmanExchange> = {}): WingmanExchange {
  return {
    id,
    ts: '2026-11-04T10:00:00Z',
    question: `question ${id}`,
    answer: `answer ${id}`,
    provider: 'anthropic',
    model: 'm1',
    effort: 'medium',
    actions: [],
    usage: { inputTokens: 100, outputTokens: 20, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0.5 },
    error: null,
    durationMs: 2500,
    ...overrides,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus());
  vi.mocked(fetchWingmanStream).mockResolvedValue({ exchanges: [makeExchange('e1'), makeExchange('e2')], hasMore: false });
});

describe('WingmanPage', () => {
  it('renders the stream newest-first in the DOM (painted newest at the bottom) with actions, readouts and the total cost', async () => {
    vi.mocked(fetchWingmanStream).mockResolvedValue({
      exchanges: [
        makeExchange('e1', { actions: [{ tool: 'set_fan', args: {}, ok: false, summary: 'Fan not found', ts: '2026-11-04T10:00:01Z' }] }),
        makeExchange('e2'),
      ],
      hasMore: false,
    });
    render(<WingmanPage serviceOnline />);

    expect(await screen.findByText('question e1')).toBeInTheDocument();
    expect(screen.getByText('answer e2')).toBeInTheDocument();
    expect(screen.getByText('set_fan')).toBeInTheDocument();
    expect(screen.getByText('Fan not found')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'wingman.action.failed' })).toBeInTheDocument();
    expect(screen.getAllByText('wingman.usage.tokens input=100 output=20')).toHaveLength(2);
    expect(screen.getByText(/wingman\.cost\.total cost=.*1\.00/)).toBeInTheDocument();
    const stream = screen.getByRole('log');
    expect(stream.textContent!.indexOf('question e2')).toBeLessThan(stream.textContent!.indexOf('question e1'));
  });

  it('shows an exchange error as an alert and renders answer HTML as text', async () => {
    vi.mocked(fetchWingmanStream).mockResolvedValue({
      exchanges: [makeExchange('e1', { error: 'provider timed out', answer: '<script>alert(1)</script>' })],
      hasMore: false,
    });
    const { container } = render(<WingmanPage serviceOnline />);

    expect(await screen.findByText('provider timed out')).toBeInTheDocument();
    expect(screen.getByText('<script>alert(1)</script>')).toBeInTheDocument();
    expect(container.querySelector('script')).toBeNull();
  });

  it('loads the next older page, before the oldest loaded exchange, only near the old end of the scroll', async () => {
    // jsdom has no layout: report a tall scroller so the first page is not auto-extended to fill the viewport.
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(1000);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
    vi.mocked(fetchWingmanStream)
      .mockResolvedValueOnce({ exchanges: [makeExchange('e3'), makeExchange('e4')], hasMore: true })
      .mockResolvedValueOnce({ exchanges: [makeExchange('e1'), makeExchange('e2')], hasMore: false });
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e3');
    const stream = screen.getByRole('log');

    stream.scrollTop = 0;
    fireEvent.scroll(stream);
    expect(fetchWingmanStream).toHaveBeenCalledTimes(1);

    stream.scrollTop = -690;
    fireEvent.scroll(stream);

    expect(await screen.findByText('question e1')).toBeInTheDocument();
    expect(fetchWingmanStream).toHaveBeenLastCalledWith('e3');
    // Newest first in the DOM (column-reverse paints it at the bottom).
    const text = stream.textContent!;
    expect(text.indexOf('question e4')).toBeLessThan(text.indexOf('question e3'));
    expect(text.indexOf('question e3')).toBeLessThan(text.indexOf('question e2'));
    expect(text.indexOf('question e2')).toBeLessThan(text.indexOf('question e1'));
  });

  it('sends a question on Enter and appends the answer at the bottom', async () => {
    vi.mocked(askWingman).mockResolvedValue({ kind: 'ok', exchange: makeExchange('e3', { question: 'new one', answer: 'fresh answer' }) });
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e1');

    const input = screen.getByRole('textbox', { name: 'wingman.input.placeholder' });
    fireEvent.input(input, { target: { value: 'new one' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(await screen.findByText('fresh answer')).toBeInTheDocument();
    expect(askWingman).toHaveBeenCalledWith('new one');
  });

  it('shows the busy notice on a 409 and keeps the text for a retry', async () => {
    vi.mocked(askWingman).mockResolvedValue({ kind: 'busy' });
    vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus({ busy: true }));
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e1');

    const input = screen.getByRole('textbox', { name: 'wingman.input.placeholder' });
    fireEvent.input(input, { target: { value: 'again' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(await screen.findByText('wingman.busy')).toBeInTheDocument();
    expect(screen.queryByText('question again')).not.toBeInTheDocument();
  });

  it('applies an effort change immediately and takes the status the service returns', async () => {
    vi.mocked(postWingmanConfig).mockResolvedValue(makeStatus({ effort: 'high' }));
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e1');

    fireEvent.click(screen.getByRole('radio', { name: 'wingman.effort.high' }));

    await waitFor(() => expect(postWingmanConfig).toHaveBeenCalledWith({ effort: 'high' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'wingman.effort.high' })).toBeChecked());
  });

  it('clears the stream only after the confirm dialog, with Cancel leaving it intact', async () => {
    vi.mocked(clearWingmanStream).mockResolvedValue(true);
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e1');

    fireEvent.click(screen.getByRole('button', { name: /wingman\.clear\.button/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'confirm.cancel' }));
    expect(clearWingmanStream).not.toHaveBeenCalled();
    expect(screen.getByText('question e1')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /wingman\.clear\.button/ }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent === 'wingman.clear.button')!);

    await waitFor(() => expect(clearWingmanStream).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText('question e1')).not.toBeInTheDocument());
  });

  it('disables the input and explains when Wingman is unavailable', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus({ available: false }));
    render(<WingmanPage serviceOnline />);

    expect(await screen.findByText('wingman.unavailable')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'wingman.input.placeholder' })).toBeDisabled();
  });

  it('renders the service-required state offline without fetching', () => {
    render(<WingmanPage serviceOnline={false} />);
    expect(screen.getByText('service-required')).toBeInTheDocument();
    expect(fetchWingmanStream).not.toHaveBeenCalled();
  });

  it('picks up an exchange added by an ask from another surface once it finishes, and blocks input meanwhile', async () => {
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e1');
    vi.mocked(fetchWingmanStream).mockResolvedValue({
      exchanges: [makeExchange('e1'), makeExchange('e2'), makeExchange('e9', { question: 'from search' })],
      hasMore: false,
    });

    act(() => { wingmanAskStarted(); });
    expect(screen.getByRole('textbox', { name: 'wingman.input.placeholder' })).toBeDisabled();
    act(() => { wingmanAskFinished(); });

    expect(await screen.findByText('from search')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'wingman.input.placeholder' })).not.toBeDisabled();
  });

  it('does not resurrect history when an older page resolves after Clear stream', async () => {
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(1000);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
    let resolveOlder!: (v: { exchanges: WingmanExchange[]; hasMore: boolean }) => void;
    vi.mocked(fetchWingmanStream)
      .mockResolvedValueOnce({ exchanges: [makeExchange('e3')], hasMore: true })
      .mockImplementationOnce(() => new Promise((resolve) => { resolveOlder = resolve; }));
    vi.mocked(clearWingmanStream).mockResolvedValue(true);
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e3');
    const stream = screen.getByRole('log');
    stream.scrollTop = -690;
    fireEvent.scroll(stream);
    await waitFor(() => expect(fetchWingmanStream).toHaveBeenCalledTimes(2));

    fireEvent.click(screen.getByRole('button', { name: /wingman\.clear\.button/ }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent === 'wingman.clear.button')!);
    await waitFor(() => expect(screen.queryByText('question e3')).not.toBeInTheDocument());

    await act(async () => { resolveOlder({ exchanges: [makeExchange('e1'), makeExchange('e2')], hasMore: true }); });
    expect(screen.queryByText('question e1')).not.toBeInTheDocument();
  });

  it('keeps an exchange that finished before a slow first load resolved', async () => {
    let resolveFirst!: (v: { exchanges: WingmanExchange[]; hasMore: boolean }) => void;
    vi.mocked(fetchWingmanStream).mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }));
    vi.mocked(askWingman).mockResolvedValue({ kind: 'ok', exchange: makeExchange('e5', { question: 'fast one', answer: 'fast answer' }) });
    render(<WingmanPage serviceOnline />);
    await waitFor(() => expect(fetchWingmanStatus).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'wingman.input.placeholder' })).not.toBeDisabled());

    const input = screen.getByRole('textbox', { name: 'wingman.input.placeholder' });
    fireEvent.input(input, { target: { value: 'fast one' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByText('fast answer')).toBeInTheDocument();

    await act(async () => { resolveFirst({ exchanges: [makeExchange('e1'), makeExchange('e2')], hasMore: false }); });
    expect(screen.getByText('fast answer')).toBeInTheDocument();
    expect(screen.getByText('question e1')).toBeInTheDocument();
  });

  it('stops fetching older pages when one adds nothing new, instead of looping', async () => {
    vi.mocked(fetchWingmanStream).mockResolvedValue({ exchanges: [makeExchange('e1')], hasMore: true });
    render(<WingmanPage serviceOnline />);
    await screen.findByText('question e1');
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });

    expect(vi.mocked(fetchWingmanStream).mock.calls.length).toBeLessThanOrEqual(3);
  });

  it('clears the load error after a later successful load', async () => {
    vi.mocked(fetchWingmanStream).mockResolvedValueOnce(null);
    render(<WingmanPage serviceOnline />);
    expect(await screen.findByText('wingman.error.load')).toBeInTheDocument();

    vi.mocked(fetchWingmanStream).mockResolvedValue({ exchanges: [makeExchange('e1')], hasMore: false });
    act(() => { wingmanAskStarted(); });
    act(() => { wingmanAskFinished(); });

    await screen.findByText('question e1');
    expect(screen.queryByText('wingman.error.load')).not.toBeInTheDocument();
  });

  it('shows the setup choice instead of the empty stream while no provider is available', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus({ available: false }));
    vi.mocked(fetchWingmanStream).mockResolvedValue({ exchanges: [], hasMore: false });
    render(<WingmanPage serviceOnline />);

    expect(await screen.findByText('setup-screen')).toBeInTheDocument();
    expect(screen.queryByRole('log')).not.toBeInTheDocument();
  });

  it('shows the stream, not setup, once a provider is available', async () => {
    vi.mocked(fetchWingmanStream).mockResolvedValue({ exchanges: [], hasMore: false });
    render(<WingmanPage serviceOnline />);

    expect(await screen.findByRole('log')).toBeInTheDocument();
    expect(screen.queryByText('setup-screen')).not.toBeInTheDocument();
  });

  it('keeps existing history visible when the provider is unavailable', async () => {
    vi.mocked(fetchWingmanStatus).mockResolvedValue(makeStatus({ available: false }));
    render(<WingmanPage serviceOnline />);

    expect(await screen.findByText('question e1')).toBeInTheDocument();
    expect(screen.queryByText('setup-screen')).not.toBeInTheDocument();
  });
});
