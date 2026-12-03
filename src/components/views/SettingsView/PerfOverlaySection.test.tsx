import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PerfOverlaySection } from './PerfOverlaySection';
import { PERF_OVERLAY_METRICS } from './perfOverlayMetrics';
import { fetchPerfOverlay, patchPerfOverlay, type PerfOverlayState } from '../../../api/perfOverlay';

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, string | number>) => (vars ? `${key}:${Object.values(vars).join('|')}` : key),
  }),
}));

vi.mock('../../../api/perfOverlay', () => ({
  fetchPerfOverlay: vi.fn(),
  patchPerfOverlay: vi.fn(),
}));

const topic = vi.hoisted(() => ({ cbs: {} as Record<string, () => void> }));
vi.mock('../../../hooks/useMultiplexSocket', () => ({
  useTopicCallback: (name: string, _enabled: boolean, cb: () => void) => { topic.cbs[name] = cb; },
}));

vi.mock('../../../api/displays', () => ({
  fetchDisplayTopology: vi.fn(async () => ({
    displays: [
      { id: 'disp-1', number: 1, name: 'Main', isPrimary: true },
      { id: 'disp-2', number: 2, name: 'Side', isPrimary: false },
    ],
  })),
}));

const state = (patch: Partial<PerfOverlayState> = {}): PerfOverlayState => ({
  supported: true, captureExclusionSupported: true, enabled: true,
  corner: 'top-left', displayId: '', scalePercent: 100,
  showGpu: true, showCpu: true, showRam: true, showFps: true, showFrametime: true, showClock: true, showPower: true,
  plate: false, hideFromCapture: false, ...patch,
});

describe('PerfOverlaySection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchPerfOverlay).mockResolvedValue(state());
    vi.mocked(patchPerfOverlay).mockImplementation(async patch => ({ ...state(), ...patch }));
  });

  it('renders nothing off Windows without asking the service', () => {
    const { container } = render(<PerfOverlaySection serviceOnline platform="macos" />);
    expect(container).toBeEmptyDOMElement();
    expect(fetchPerfOverlay).not.toHaveBeenCalled();
  });

  it('renders nothing when the service reports it unsupported', async () => {
    vi.mocked(fetchPerfOverlay).mockResolvedValue(state({ supported: false }));
    const { container } = render(<PerfOverlaySection serviceOnline platform="windows" />);
    await waitFor(() => expect(fetchPerfOverlay).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('shows only the master toggle while off, and posts enabled when turned on', async () => {
    vi.mocked(fetchPerfOverlay).mockResolvedValue(state({ enabled: false }));
    render(<PerfOverlaySection serviceOnline platform="windows" />);
    const master = await screen.findByRole('switch', { name: /settings.perfOverlay.master.label/ });
    expect(screen.queryByText('settings.perfOverlay.position.label')).toBeNull();
    fireEvent.click(master);
    await waitFor(() => expect(patchPerfOverlay).toHaveBeenCalledWith({ enabled: true }));
  });

  it('renders every metric as a pressed chip in one group and posts a toggle as a one-field patch', async () => {
    render(<PerfOverlaySection serviceOnline platform="windows" />);
    const group = await screen.findByRole('group', { name: 'settings.perfOverlay.metrics.label' });
    const chips = within(group).getAllByRole('button');
    expect(chips).toHaveLength(PERF_OVERLAY_METRICS.length);
    chips.forEach(c => expect(c).toHaveAttribute('aria-pressed', 'true'));
    fireEvent.click(within(group).getByRole('button', { name: 'settings.perfOverlay.metric.cpu' }));
    await waitFor(() => expect(patchPerfOverlay).toHaveBeenCalledWith({ showCpu: false }));
  });

  it('shows an unselected metric as not pressed and turns it on', async () => {
    vi.mocked(fetchPerfOverlay).mockResolvedValue(state({ showPower: false }));
    render(<PerfOverlaySection serviceOnline platform="windows" />);
    const chip = await screen.findByRole('button', { name: 'settings.perfOverlay.metric.power' });
    expect(chip).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(chip);
    await waitFor(() => expect(patchPerfOverlay).toHaveBeenCalledWith({ showPower: true }));
  });

  it('hides the capture toggle when capture exclusion is unsupported', async () => {
    vi.mocked(fetchPerfOverlay).mockResolvedValue(state({ captureExclusionSupported: false }));
    render(<PerfOverlaySection serviceOnline platform="windows" />);
    await screen.findByText('settings.perfOverlay.plate.label');
    expect(screen.queryByText('settings.perfOverlay.hideFromCapture.label')).toBeNull();
  });

  it('shows the capture toggle when supported and posts it', async () => {
    render(<PerfOverlaySection serviceOnline platform="windows" />);
    fireEvent.click(await screen.findByRole('switch', { name: /settings.perfOverlay.hideFromCapture.label/ }));
    await waitFor(() => expect(patchPerfOverlay).toHaveBeenCalledWith({ hideFromCapture: true }));
  });

  it('has no show mode, interval or shortcut rows', async () => {
    render(<PerfOverlaySection serviceOnline platform="windows" />);
    await screen.findByText('settings.perfOverlay.plate.label');
    expect(screen.queryByText('settings.perfOverlay.show.label')).toBeNull();
    expect(screen.queryByText('settings.perfOverlay.interval.label')).toBeNull();
    expect(screen.queryByText('settings.perfOverlay.shortcut.label')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('keeps following the prefs topic after a size drag that never committed', async () => {
    render(<PerfOverlaySection serviceOnline platform="windows" />);
    const slider = await screen.findByRole('slider', { name: 'settings.perfOverlay.size.label' });
    fireEvent.change(slider, { target: { value: '120' } });
    expect(slider).toHaveValue('120');
    expect(patchPerfOverlay).not.toHaveBeenCalled();
    vi.mocked(fetchPerfOverlay).mockResolvedValue(state({ enabled: false }));
    await act(async () => { topic.cbs.prefs(); });
    await waitFor(() => expect(screen.getByRole('switch', { name: /settings.perfOverlay.master.label/ })).not.toBeChecked());
  });

  it('follows an external enabled change in both directions via the prefs topic', async () => {
    vi.mocked(fetchPerfOverlay).mockResolvedValue(state({ enabled: false }));
    render(<PerfOverlaySection serviceOnline platform="windows" />);
    const master = await screen.findByRole('switch', { name: /settings.perfOverlay.master.label/ });
    expect(master).not.toBeChecked();
    vi.mocked(fetchPerfOverlay).mockResolvedValue(state({ enabled: true }));
    await act(async () => { topic.cbs.prefs(); });
    await waitFor(() => expect(screen.getByRole('switch', { name: /settings.perfOverlay.master.label/ })).toBeChecked());
    vi.mocked(fetchPerfOverlay).mockResolvedValue(state({ enabled: false }));
    await act(async () => { topic.cbs.prefs(); });
    await waitFor(() => expect(screen.getByRole('switch', { name: /settings.perfOverlay.master.label/ })).not.toBeChecked());
  });
});
