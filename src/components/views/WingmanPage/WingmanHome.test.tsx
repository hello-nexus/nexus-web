import { takeMonitoringApp } from '../../../panel/widgets/monitoring/monitoringRangeNav';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CommandPaletteCtx, type PaletteController } from '../../../search/CommandPaletteContext';
import { WingmanHome } from './WingmanHome';
import { EMPTY_HOME_INPUTS, type HomeInputs } from './homeInsights';
import type { HandledInputs } from './useHandledEvents';
import type { ScanLoad } from './scan/useScanFindings';
import { FIXTURE_FINDINGS, FIXTURE_ITEMS } from './scan/scanFixtures';
import { resetScanFindingsStore } from './scan/scanFindingsStore';
import type { ScanFindings, ScanItem } from '../../../api/wingmanScan';
import { forgetCleanupJob } from './scan/useCleanupRun';

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({
    language: 'en-US',
    t: (key: string, params?: Record<string, string | number>) => (params && Object.keys(params).length > 0 ? `${key} ${JSON.stringify(params)}` : key),
  }),
}));

const state = vi.hoisted(() => ({ inputs: null as unknown as HomeInputs, handled: null as unknown as HandledInputs, scan: { kind: 'unavailable' } as ScanLoad, start: vi.fn(), refresh: vi.fn(async () => undefined), running: false, loadedHidden: false }));
const api = vi.hoisted(() => ({ putScanMark: vi.fn(), startCleanup: vi.fn(), fetchCleanupJob: vi.fn(), markScanSeen: vi.fn(), scanSeenSupported: vi.fn(() => true) }));
vi.mock('../../../api/wingmanScan', () => ({ ...api, seenKeyPostable: (k: string) => k.length > 0 && k.length <= 512 }));
vi.mock('./useHomeInputs', () => ({ useHomeInputs: () => state.inputs }));
vi.mock('./scan/useScanFindings', () => ({
  useScanFindings: () => ({ load: state.scan, refresh: state.refresh, refreshQuiet: state.refresh, loadedHidden: state.loadedHidden }),
  useReadFailureNotice: () => undefined,
  useScanRun: () => ({ running: state.running, progress: null, startFailed: false, start: state.start }),
}));
vi.mock('./useHandledEvents', () => ({ useHandledEvents: () => state.handled, EMPTY_HANDLED_INPUTS: { nowMs: 0, events: [] } }));

const HOUR = 3_600_000;
const NOW = new Date(2026, 11, 11, 12).getTime();
const play = (name: string, hoursAgo: number, hours: number, avgFps = 100) => ({ id: name, gameKey: name, name, store: 'steam', startedUtcMs: NOW - hoursAgo * HOUR, endedUtcMs: NOW - (hoursAgo - hours) * HOUR, avgFps });
const goodInputs = (): HomeInputs => ({
  ...EMPTY_HOME_INPUTS,
  loaded: true,
  nowMs: NOW,
  fromMs: NOW - 7 * 24 * HOUR,
  apps: [{ name: 'Chrome', avg: 31.2, max: 80, points: [] }, { name: 'Game', avg: 12, max: 50, points: [] }],
  temps: { supported: true, bucketMinutes: 5, retentionDays: 30, episodes: [{ componentId: 'gpu', kind: 'gpu', name: 'GPU', startUtc: new Date(NOW - 3 * HOUR).toISOString(), endUtc: new Date(NOW - 2 * HOUR).toISOString(), peakC: 95, thresholdC: 90 }], series: [{ id: 'gpu', kind: 'gpu', name: 'GPU', points: [{ t: NOW - 3 * HOUR, avg: 70, max: 88 }] }] },
  sessions: [play('Doom', 30, 2), play('Halo', 20, 4)],
  days: [{ date: '2026-12-10', totalMs: HOUR, pickups: 1, apps: [], hourlyMs: Array.from({ length: 24 }, (_, h) => (h === 21 ? HOUR : 0)) }],
});

const goView = vi.fn();
const host = { goView, goSection: vi.fn() };
const palette = { isOpen: false, open: vi.fn(), close: vi.fn(), toggle: vi.fn(), host } as PaletteController;

const renderHome = (props: Partial<React.ComponentProps<typeof WingmanHome>> = {}, withHost = true) =>
  render(
    <CommandPaletteCtx.Provider value={withHost ? palette : null}>
      <WingmanHome serviceOnline disabled={false} onRun={vi.fn()} onOpenWidgets={vi.fn()} onOpenLighting={vi.fn()} {...props} />
    </CommandPaletteCtx.Provider>,
  );

const he = (id: number, kind: string, ageMs: number, detail: string | null = null) => ({ id, t: NOW - ageMs, kind, detail });
const handledInputs = (): HandledInputs => ({
  nowMs: NOW,
  events: [
    he(1, 'auto.lighting-restored', 1 * HOUR, 'resume'), he(2, 'auto.lighting-restored', 5 * HOUR, 'unlock'), he(3, 'auto.lights-off', 6 * HOUR, 'sleep'),
    he(4, 'auto.conflict-ended', 2 * HOUR, 'Armoury Crate'), he(5, 'thermalGuard', 3 * HOUR, '96'),
    he(6, 'auto.device-reconnected', 20 * 24 * HOUR, 'LCD'),
  ],
});

beforeEach(() => {
  state.handled = { nowMs: 0, events: [] };
  state.inputs = goodInputs();
  state.scan = { kind: 'unavailable' };
  state.start.mockReset();
  state.refresh.mockClear();
  state.running = false;
  state.loadedHidden = false;
  goView.mockReset();
  api.markScanSeen.mockReset().mockResolvedValue({ result: 'ok', unmarked: [] });
  api.scanSeenSupported.mockReset().mockReturnValue(true);
  resetScanFindingsStore();
});

describe('WingmanHome summary', () => {
  it('shows the insight cards at once, with nothing to expand', () => {
    renderHome();
    expect(screen.getByRole('region', { name: 'wingman.home.summary.title' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /wingman\.home\.summary/ })).toBeNull();
  });

  it('shows six insight cards with a heading, a value and a detail each', () => {
    renderHome();
    const section = screen.getByRole('region', { name: 'wingman.home.summary.title' });
    expect(within(section).getAllByRole('button')).toHaveLength(6);
    expect(screen.getByText('wingman.home.card.appPeak.title')).toBeInTheDocument();
    expect(screen.getByText('80%')).toBeInTheDocument();
    expect(screen.getByText('wingman.home.card.appPeak.detail {"app":"Chrome"}')).toBeInTheDocument();
    expect(screen.getByText('wingman.home.card.peakTemp.detail {"part":"GPU","day":"Friday"}')).toBeInTheDocument();
  });

  it('shows nothing of the summary when no source has data', () => {
    state.inputs = EMPTY_HOME_INPUTS;
    renderHome();
    expect(screen.queryByRole('region', { name: 'wingman.home.summary.title' })).toBeNull();
  });

  it('shortens a long app name in the card detail and keeps the full text in the tooltip', async () => {
    const long = `${'A'.repeat(40)} (Build Pipeline)`;
    state.inputs = { ...goodInputs(), apps: [{ name: long, avg: 10, max: 90, points: [] }] };
    renderHome();
    const short = `${'A'.repeat(23)}\u2026`;
    const detail = screen.getByText(`wingman.home.card.appPeak.detail {"app":"${short}"}`);
    expect(detail.className).toMatch(/clamped/);
    fireEvent.pointerEnter(detail, { pointerType: 'mouse' });
    expect(await screen.findByRole('tooltip')).toHaveTextContent(`wingman.home.card.appPeak.detail {"app":"${long}"}`);
  });

  it('names a clickable card for assistive tech with its full text, and shows no tooltip when nothing was shortened', () => {
    renderHome();
    const card = screen.getByRole('button', { name: 'wingman.home.card.appPeak.title: 80%. wingman.home.card.appPeak.detail {"app":"Chrome"}' });
    fireEvent.pointerEnter(screen.getByText('wingman.home.card.appPeak.detail {"app":"Chrome"}'), { pointerType: 'mouse' });
    expect(card).toBeInTheDocument();
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('opens the place a card refers to', () => {
    renderHome();
    fireEvent.click(screen.getByText('wingman.home.card.appPeak.detail {"app":"Chrome"}'));
    expect(goView).toHaveBeenCalledWith('monitoring', 'cpu');
    expect(takeMonitoringApp()).toBe('Chrome');
    fireEvent.click(screen.getByText('wingman.home.card.peakTemp.detail {"part":"GPU","day":"Friday"}'));
    expect(goView).toHaveBeenLastCalledWith('diagnostics', 'cooling');
  });

  it('leaves the cards informational without a navigation host', () => {
    renderHome({}, false);
    expect(screen.queryByRole('button', { name: /wingman\.home\.card/ })).toBeNull();
    expect(screen.getByText('wingman.home.card.appPeak.title')).toBeInTheDocument();
  });
});


describe('WingmanHome pillars', () => {
  it('leads with the three things Wingman does, each opening its tab', () => {
    const open = { onOpenScan: vi.fn(), onOpenWidgets: vi.fn(), onOpenLighting: vi.fn() };
    renderHome(open);
    const pillars = [/^wingman\.home\.pillar\.scan\.title/, /^wingman\.widgets\.intro\.title/, /^wingman\.lighting\.intro\.title/]
      .map(name => screen.getByRole('button', { name }));
    expect(screen.getAllByRole('button').slice(0, 3)).toEqual(pillars);
    pillars.forEach(p => fireEvent.click(p));
    Object.values(open).forEach(fn => expect(fn).toHaveBeenCalledTimes(1));
  });
});

const homeRegion = (name: string) => screen.getByRole('region', { name });
const recs = () => homeRegion('wingman.home.rec.title');
const recCards = () => Array.from(recs().querySelectorAll<HTMLElement>('li[class*="recItem"]'));
const recCard = (name: string) => within(recCards().find(li => li.textContent?.includes(name))!);

describe('WingmanHome leads with the PC checkup', () => {
  const clearItems = (extra: object = {}) => ({ ...FIXTURE_FINDINGS, items: FIXTURE_FINDINGS.items.map(i => ({ ...i, recommended: undefined, ...extra })) });
  const checkup = () => homeRegion('wingman.home.checkup.title');

  it('has no status hero, and carries the scan verdict in the Apps row that opens Scan', () => {
    const onOpenScan = vi.fn();
    state.scan = { kind: 'ok', data: FIXTURE_FINDINGS };
    renderHome({ onOpenScan });
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
    fireEvent.click(within(checkup()).getByRole('button', { name: /wingman\.home\.checkup\.row\.apps/ }));
    expect(onOpenScan).toHaveBeenCalledTimes(1);
    expect(within(checkup()).getByText('wingman.home.checkup.apps.warn.other {"count":"3"}')).toBeInTheDocument();
  });

  it('shows what cleaning up gives back and the undo reassurance under the clean-up title', () => {
    state.scan = { kind: 'ok', data: FIXTURE_FINDINGS };
    renderHome();
    const section = recs();
    expect(within(section).getByText('wingman.undo.restore')).toBeInTheDocument();
    expect(within(section).getByText('wingman.hero.gives.title')).toBeInTheDocument();
    expect(within(section).getByText('922 MB')).toBeInTheDocument();
  });

  it('keeps the last-checked line and a check-again button in the checkup', () => {
    state.scan = { kind: 'ok', data: FIXTURE_FINDINGS };
    renderHome();
    expect(within(checkup()).getByText(/wingman\.hero\.checked/)).toBeInTheDocument();
    fireEvent.click(within(checkup()).getByRole('button', { name: 'wingman.hero.again' }));
    expect(state.start).toHaveBeenCalledTimes(1);
  });

  it('invites the first check in the Apps row and starts it from the checkup', () => {
    state.scan = { kind: 'ok', data: { lastScanUtcMs: 0, supported: true, items: [], changes: [] } };
    renderHome();
    expect(within(checkup()).getByText('wingman.hero.never.sub')).toBeInTheDocument();
    fireEvent.click(within(checkup()).getByRole('button', { name: 'wingman.hero.never.button' }));
    expect(state.start).toHaveBeenCalledTimes(1);
  });

  it('says the apps are being checked while a scan runs', () => {
    state.running = true;
    state.scan = { kind: 'ok', data: FIXTURE_FINDINGS };
    renderHome();
    expect(within(checkup()).getByText('wingman.hero.checking.title')).toBeInTheDocument();
  });

  it('makes no claim about the apps when nothing was judged, and carries the gate where the cards would be', () => {
    state.scan = { kind: 'ok', data: clearItems({ explainState: 'unavailable', explainReason: 'not-entitled' }) };
    renderHome({ blocked: <div>GATE</div> });
    expect(within(checkup()).getByText('wingman.hero.locked.title')).toBeInTheDocument();
    expect(within(checkup()).queryByText(/wingman\.home\.checkup\.apps\.good/)).toBeNull();
    expect(screen.getAllByText('GATE')).toHaveLength(1);
  });

  it('says Wingman is still looking while a share of the apps awaits an explanation', () => {
    state.scan = { kind: 'ok', data: clearItems({ explainState: 'pending', explainReason: 'queued' }) };
    renderHome();
    expect(within(checkup()).getByText('wingman.hero.looking.title')).toBeInTheDocument();
  });

  it('vouches for the apps once they were judged', () => {
    state.scan = { kind: 'ok', data: clearItems() };
    renderHome();
    expect(within(checkup()).getByText('wingman.home.checkup.apps.good.other {"count":"9"}')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'wingman.home.rec.title' })).toBeNull();
  });

  it('shows placeholder rows and no claim while the findings load', () => {
    state.scan = { kind: 'loading' };
    state.inputs = EMPTY_HOME_INPUTS;
    renderHome();
    expect(checkup().querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByText(/wingman\.home\.checkup\.apps/)).toBeNull();
  });

  it('says so quietly when the service is offline or the read failed, and offers a retry', () => {
    state.scan = { kind: 'failed' };
    const failed = renderHome();
    expect(screen.getByText(/wingman\.hero\.failed\.title/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'wingman.scan.retry' }));
    expect(state.refresh).toHaveBeenCalled();
    failed.unmount();
    renderHome({ serviceOnline: false });
    expect(screen.getByText(/wingman\.hero\.offline\.title/)).toBeInTheDocument();
  });

  it('shows nothing about the apps when this service has no scan', () => {
    state.scan = { kind: 'unavailable' };
    renderHome();
    expect(screen.queryByText(/wingman\.home\.checkup\.row\.apps/)).toBeNull();
  });
});

describe('WingmanHome checkup', () => {
  it('lists the checks the page has data for, each opening the place behind it', () => {
    const onOpenScan = vi.fn();
    state.scan = { kind: 'ok', data: FIXTURE_FINDINGS };
    renderHome({ onOpenScan });
    const section = homeRegion('wingman.home.checkup.title');
    expect(within(section).getByText('wingman.home.checkup.row.apps')).toBeInTheDocument();
    expect(within(section).getByText('wingman.home.checkup.row.temps')).toBeInTheDocument();
    expect(within(section).queryByText('wingman.home.checkup.row.drives')).toBeNull();
    fireEvent.click(within(section).getByRole('button', { name: /wingman\.home\.checkup\.row\.apps/ }));
    expect(onOpenScan).toHaveBeenCalledTimes(1);
    fireEvent.click(within(section).getByRole('button', { name: /wingman\.home\.checkup\.row\.temps/ }));
    expect(goView).toHaveBeenCalledWith('diagnostics', 'cooling');
  });

  it('shows no checkup when no source has data', () => {
    state.inputs = EMPTY_HOME_INPUTS;
    renderHome();
    expect(screen.queryByRole('region', { name: 'wingman.home.checkup.title' })).toBeNull();
  });
});

describe('WingmanHome recommendations', () => {
  beforeEach(() => {
    forgetCleanupJob();
    api.putScanMark.mockReset().mockResolvedValue(true);
    api.startCleanup.mockReset().mockResolvedValue({ jobId: 'j1' });
    api.fetchCleanupJob.mockReset().mockResolvedValue({ jobId: 'j1', state: 'running', actions: [{ key: 'hikvision|hikcentral lite', action: 'uninstall', status: 'running' }] });
    state.scan = { kind: 'ok', data: FIXTURE_FINDINGS };
  });

  it('puts forward at most three, the heaviest first, each with what it gives back', () => {
    renderHome();
    const cards = recCards();
    expect(cards).toHaveLength(3);
    expect(cards[0]).toHaveTextContent('HikCentral Lite');
    expect(within(cards[0]).getByText('wingman.home.rec.give.mem {"value":"917 MB"}')).toBeInTheDocument();
  });

  it('shows nothing when nothing is recommended', () => {
    state.scan = { kind: 'ok', data: { ...FIXTURE_FINDINGS, items: FIXTURE_FINDINGS.items.map(i => ({ ...i, recommended: undefined })) } };
    renderHome();
    expect(screen.queryByRole('region', { name: 'wingman.home.rec.title' })).toBeNull();
  });

  it('asks first, with Cancel on the left, and starts the one job only on confirm', async () => {
    renderHome();
    fireEvent.click(recCard('HikCentral Lite').getByRole('button', { name: 'wingman.scan.action.uninstall' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('wingman.undo.restore')).toBeInTheDocument();
    expect(within(dialog).getAllByRole('button')[0]).toHaveTextContent('confirm.cancel');
    expect(api.startCleanup).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'wingman.scan.action.uninstall' }));
    await waitFor(() => expect(api.startCleanup).toHaveBeenCalledTimes(1));
    expect(api.startCleanup).toHaveBeenCalledWith([{ key: 'hikvision|hikcentral lite', action: 'uninstall' }], false);
    expect(await screen.findByText('wingman.scan.cleanup.running')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'wingman.scan.action.uninstall' })).toBeNull();
  });

  it('uses the startup wording and no restore point for a startup-only item', async () => {
    renderHome();
    fireEvent.click(recCard('SoftLandingRefreshForExpirationTask').getByRole('button', { name: 'wingman.scan.cleanup.action.disable-startup' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByRole('button', { name: 'wingman.scan.startup.off.confirm' })).toBeInTheDocument();
    expect(within(dialog).queryByText('wingman.undo.restore')).toBeNull();
  });

  it('keeps an app with one request in flight, however often Keep is pressed', async () => {
    let release: (v: boolean) => void = () => undefined;
    api.putScanMark.mockReturnValue(new Promise<boolean>(resolve => { release = resolve; }));
    renderHome();
    const keep = recCard('HikCentral Lite').getByRole('button', { name: 'wingman.scan.action.known' });
    fireEvent.click(keep);
    fireEvent.click(keep);
    expect(api.putScanMark).toHaveBeenCalledTimes(1);
    expect(api.putScanMark).toHaveBeenCalledWith('hikvision|hikcentral lite', 'known');
    release(true);
    await waitFor(() => expect(keep).toBeEnabled());
  });

  it('puts the summary card above the app cards, and the job view in that same card once a job shows', async () => {
    renderHome();
    const intro = screen.getByRole('list', { name: 'wingman.hero.gives.title' }).closest('[class*="recIntro"]')!;
    expect(intro.compareDocumentPosition(recs().querySelector('li[class*="recItem"]')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(intro.contains(recs())).toBe(false);

    api.fetchCleanupJob.mockResolvedValue({ jobId: 'j1', state: 'done', actions: [{ key: 'hikvision|hikcentral lite', action: 'uninstall', status: 'done', freedMemMb: 917 }] });
    fireEvent.click(recCard('HikCentral Lite').getByRole('button', { name: 'wingman.scan.action.uninstall' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'wingman.scan.action.uninstall' }));
    const card = (await screen.findByText('wingman.hero.cleaned.gives')).closest('[class*="recIntro"]')!;
    expect(within(card as HTMLElement).getByRole('button', { name: 'wingman.scan.cleanup.close' })).toBeInTheDocument();
  });

  it('shows the outcome in the clean-up section once it finishes, with only measured amounts', async () => {
    api.fetchCleanupJob.mockResolvedValue({ jobId: 'j1', state: 'done', actions: [{ key: 'hikvision|hikcentral lite', action: 'uninstall', status: 'done', freedMemMb: 917, freedDiskMb: 14_336 }] });
    renderHome();
    fireEvent.click(recCard('HikCentral Lite').getByRole('button', { name: 'wingman.scan.action.uninstall' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'wingman.scan.action.uninstall' }));
    expect(await screen.findByText('wingman.hero.cleaned.gives')).toBeInTheDocument();
    const result = screen.getByRole('region', { name: 'wingman.home.rec.result' });
    expect(within(result).getByText('917 MB')).toBeInTheDocument();
    expect(within(result).getByText('14 GB')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'wingman.scan.cleanup.close' }));
    expect(await screen.findByRole('region', { name: 'wingman.home.rec.title' })).toBeInTheDocument();
  });

  it('says so on Home when the service refuses the clean-up, and keeps the buttons usable', async () => {
    api.startCleanup.mockResolvedValue({ jobId: null, code: 'restore-point-failed' });
    renderHome();
    fireEvent.click(recCard('HikCentral Lite').getByRole('button', { name: 'wingman.scan.action.uninstall' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'wingman.scan.action.uninstall' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('wingman.scan.code.restore-point-failed');
    expect(recCard('HikCentral Lite').getByRole('button', { name: 'wingman.scan.action.uninstall' })).toBeEnabled();
  });

  it('says the clean-up could not start when the service gave no reason', async () => {
    api.startCleanup.mockResolvedValue({ jobId: null });
    renderHome();
    fireEvent.click(recCard('HikCentral Lite').getByRole('button', { name: 'wingman.scan.action.uninstall' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'wingman.scan.action.uninstall' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('wingman.scan.cleanup.startFailed');
  });

  it('reads the findings again to adopt a clean-up that is already running elsewhere', async () => {
    api.startCleanup.mockResolvedValue({ jobId: null, code: 'cleanup-running' });
    renderHome();
    fireEvent.click(recCard('HikCentral Lite').getByRole('button', { name: 'wingman.scan.action.uninstall' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'wingman.scan.action.uninstall' }));
    await waitFor(() => expect(state.refresh).toHaveBeenCalled());
  });

  it('shows no "gives you back" or undo line above a result where nothing was done', async () => {
    api.fetchCleanupJob.mockResolvedValue({ jobId: 'j1', state: 'done', actions: [{ key: 'hikvision|hikcentral lite', action: 'uninstall', status: 'failed' }] });
    renderHome();
    fireEvent.click(recCard('HikCentral Lite').getByRole('button', { name: 'wingman.scan.action.uninstall' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'wingman.scan.action.uninstall' }));
    const result = await screen.findByRole('region', { name: 'wingman.home.rec.result' });
    await waitFor(() => expect(within(result).queryByText('wingman.scan.cleanup.running')).toBeNull());
    expect(within(result).queryByText('wingman.hero.gives.title')).toBeNull();
    expect(within(result).queryByText('wingman.undo.restore')).toBeNull();
  });

  it('locks Clean up and Keep when the service goes offline after a load, and says so', () => {
    renderHome({ serviceOnline: false });
    for (const card of recCards()) for (const button of within(card).getAllByRole('button')) expect(button).toBeDisabled();
    expect(screen.getByText(/wingman\.hero\.offline\.title/)).toBeInTheDocument();
    expect(within(homeRegion('wingman.home.checkup.title')).queryByRole('button', { name: /wingman\.home\.checkup\.row/ })).toBeNull();
  });

  it('offers no new check while a clean-up runs', async () => {
    renderHome();
    expect(within(homeRegion('wingman.home.checkup.title')).getByRole('button', { name: 'wingman.hero.again' })).toBeInTheDocument();
    fireEvent.click(recCard('HikCentral Lite').getByRole('button', { name: 'wingman.scan.action.uninstall' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'wingman.scan.action.uninstall' }));
    await screen.findByText('wingman.scan.cleanup.running');
    expect(within(homeRegion('wingman.home.checkup.title')).queryByRole('button', { name: 'wingman.hero.again' })).toBeNull();
  });

  it('keeps every card button off while a scan is running', () => {
    state.running = true;
    renderHome();
    for (const card of recCards()) {
      for (const button of within(card).getAllByRole('button')) expect(button).toBeDisabled();
    }
  });

  it('titles the section as the clean-up while a result is showing', async () => {
    renderHome();
    fireEvent.click(recCard('HikCentral Lite').getByRole('button', { name: 'wingman.scan.action.uninstall' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'wingman.scan.action.uninstall' }));
    expect(await screen.findByRole('region', { name: 'wingman.home.rec.result' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'wingman.home.rec.title' })).toBeNull();
  });

  it('sends See all to the Scan tab', () => {
    const onOpenScan = vi.fn();
    renderHome({ onOpenScan });
    fireEvent.click(within(recs()).getByRole('button', { name: 'wingman.home.rec.seeAll' }));
    expect(onOpenScan).toHaveBeenCalledTimes(1);
  });

  it('renders a community-sourced name as text, never as markup', () => {
    const hostile = '<img src=x onerror=alert(1)>Evil';
    state.scan = { kind: 'ok', data: { ...FIXTURE_FINDINGS, items: FIXTURE_FINDINGS.items.map(i => (i.name === 'HikCentral Lite' ? { ...i, name: hostile } : i)) } };
    const { container } = renderHome();
    expect(screen.getByText(hostile)).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
  });
});

describe('WingmanHome handled for you', () => {
  beforeEach(() => { state.handled = handledInputs(); });

  it('tallies the week and lists the latest three, with the rest behind Show more', () => {
    renderHome();
    const section = homeRegion('wingman.home.handled.title');
    expect(within(section).getByText('wingman.home.handled.hero.week.other {"count":"5"}')).toBeInTheDocument();
    expect(within(section).getAllByRole('listitem')).toHaveLength(3);
    fireEvent.click(within(section).getByRole('button', { name: 'wingman.home.handled.more' }));
    expect(within(section).getAllByRole('listitem')).toHaveLength(5);
    fireEvent.click(within(section).getByRole('button', { name: 'wingman.home.handled.less' }));
    expect(within(section).getAllByRole('listitem')).toHaveLength(3);
  });

  it('lists the daily check as a feed line without counting it in the tally, and opens Scan from it', () => {
    const onOpenScan = vi.fn();
    state.handled = { nowMs: NOW, events: [he(9, 'auto.scan-checked', 30 * 60_000, 'items=144;new=3;recommended=9')] };
    renderHome({ onOpenScan });
    const section = homeRegion('wingman.home.handled.title');
    expect(within(section).queryByText(/wingman\.home\.handled\.hero/)).toBeNull();
    fireEvent.click(within(section).getByRole('button', { name: /wingman\.home\.handled\.feed\.scanChecked/ }));
    expect(onOpenScan).toHaveBeenCalledTimes(1);
  });

  it('leaves an event older than a week out of both the tally and the feed', () => {
    renderHome();
    fireEvent.click(screen.getByRole('button', { name: 'wingman.home.handled.more' }));
    expect(screen.queryByText(/deviceReconnected/)).toBeNull();
  });

  it('opens the place behind an activity', () => {
    renderHome();
    fireEvent.click(within(homeRegion('wingman.home.handled.title')).getByRole('button', { name: /wingman\.home\.handled\.feed\.lightingRestored\.resume/ }));
    expect(goView).toHaveBeenCalledWith('lighting', null);
  });

  it('says what Wingman freed only from measured totals, and renders nothing when there is nothing to say', () => {
    state.handled = { nowMs: NOW, events: [] };
    renderHome();
    expect(screen.queryByRole('region', { name: 'wingman.home.handled.title' })).toBeNull();
    state.scan = { kind: 'ok', data: { ...FIXTURE_FINDINGS, reclaimed: { memMb: 1200, diskMb: 15_360, startupItems: 3, sinceUtcMs: 1 } } };
    renderHome();
    expect(screen.getByText('wingman.home.scan.freedBoth {"disk":"15 GB","mem":"1.2 GB"}')).toBeInTheDocument();
  });

  it('says only the part that was measured', () => {
    state.handled = { nowMs: NOW, events: [] };
    state.scan = { kind: 'ok', data: { ...FIXTURE_FINDINGS, reclaimed: { memMb: 0, diskMb: 2048, startupItems: 0, sinceUtcMs: 1 } } };
    renderHome();
    expect(screen.getByText('wingman.home.scan.freedDisk {"disk":"2 GB"}')).toBeInTheDocument();
    expect(screen.queryByText(/freedBoth|freedMem/)).toBeNull();
  });
});

describe('WingmanHome ask', () => {
  const sendButton = () => screen.getByRole('button', { name: 'wingman.home.ask.send' });
  const box = () => screen.getByRole('textbox', { name: 'wingman.scan.action.ask' });

  it('hands a typed question to the chat and clears the box, and ignores an empty one', () => {
    const onRun = vi.fn();
    renderHome({ onRun });
    expect(sendButton()).toBeDisabled();
    fireEvent.input(box(), { target: { value: '  why is my fan loud?  ' } });
    fireEvent.click(sendButton());
    expect(onRun).toHaveBeenCalledWith('why is my fan loud?', 'analyze');
    expect(box()).toHaveValue('');
  });

  it('offers four suggestions that name this PC, always including the lighting game one', () => {
    renderHome();
    expect(screen.getByRole('button', { name: 'wingman.home.example.appCpu {"app":"Chrome"}' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'wingman.home.example.hot {"part":"GPU"}' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'wingman.home.example.gamePerf {"game":"Halo"}' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'wingman.home.example.lightingGame {"game":"Halo"}' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'wingman.home.group.analyze' })).toBeNull();
  });

  it('runs a suggestion with its group', () => {
    const onRun = vi.fn();
    renderHome({ onRun });
    fireEvent.click(screen.getByRole('button', { name: 'wingman.home.example.lightingGame {"game":"Halo"}' }));
    expect(onRun).toHaveBeenCalledWith('wingman.home.example.lightingGame {"game":"Halo"}', 'tune');
  });

  it('shows the full grouped list behind More ideas', () => {
    const onRun = vi.fn();
    renderHome({ onRun });
    fireEvent.click(screen.getByRole('button', { name: 'wingman.home.ask.more' }));
    for (const group of ['analyze', 'report', 'build', 'tune']) {
      expect(screen.getByRole('group', { name: `wingman.home.group.${group}` })).toBeInTheDocument();
    }
    expect(within(screen.getByRole('group', { name: 'wingman.home.group.tune' })).getAllByRole('button')).toHaveLength(4);
    fireEvent.click(screen.getByRole('button', { name: 'wingman.home.example.tempsWidget' }));
    expect(onRun).toHaveBeenLastCalledWith('wingman.home.example.tempsWidget', 'build');
    expect(screen.getByRole('button', { name: 'wingman.home.example.scanSlowing' })).toBeInTheDocument();
  });

  it('shortens a long name in a suggestion label but sends the full name', () => {
    const long = `${'G'.repeat(40)} (Edition)`;
    state.inputs = { ...goodInputs(), sessions: [play(long, 30, 4)] };
    const onRun = vi.fn();
    renderHome({ onRun });
    const short = `${'G'.repeat(23)}…`;
    fireEvent.click(screen.getByRole('button', { name: `wingman.home.example.gamePerf {"game":"${short}"}` }));
    expect(onRun).toHaveBeenCalledWith(`wingman.home.example.gamePerf {"game":"${long}"}`, 'analyze');
  });

  it('uses the general prompts when the PC has no data', () => {
    state.inputs = EMPTY_HOME_INPUTS;
    renderHome();
    expect(screen.getByRole('button', { name: 'wingman.home.example.appCpuGeneral' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'wingman.home.example.hotGeneral' })).toBeInTheDocument();
  });

  it('disables the box and the suggestions and shows the blocked state while Wingman Pro cannot run', () => {
    renderHome({ disabled: true, blocked: <p>blocked-gate</p> });
    expect(screen.getByText('blocked-gate')).toBeInTheDocument();
    expect(box()).toBeDisabled();
    expect(screen.getByRole('button', { name: /wingman\.home\.example\.hot/ })).toBeDisabled();
  });
});

describe('WingmanHome new since you last looked', () => {
  const rtk = FIXTURE_ITEMS.find(i => i.name === 'RtkAudUService')!;
  const hik = FIXTURE_ITEMS.find(i => i.name === 'HikCentral Lite')!;
  const fresh = (key: string, over: Partial<ScanItem> = {}): ScanItem => ({ ...rtk, key, name: key, isNew: true, unseen: true, ...over });
  const findingsWith = (extra: ScanItem[], over: Partial<ScanFindings> = {}): ScanFindings => ({ ...FIXTURE_FINDINGS, items: [...FIXTURE_ITEMS, ...extra], ...over });
  const legacyScan = (): ScanFindings => { const f = findingsWith([fresh('Odd Helper')]); return { ...f, items: f.items.map(i => ({ ...i, unseen: undefined })) }; };
  const newBlock = () => screen.queryByRole('region', { name: 'wingman.home.new.title' });
  const newCards = () => Array.from(newBlock()!.querySelectorAll<HTMLElement>('li[class*="recItem"]'));
  const tree = () => (
    <CommandPaletteCtx.Provider value={palette}>
      <WingmanHome serviceOnline disabled={false} onRun={vi.fn()} onOpenScanNew={onNew} />
    </CommandPaletteCtx.Provider>
  );
  const onNew = vi.fn();
  beforeEach(() => { onNew.mockReset(); forgetCleanupJob(); });

  it('lists the unseen flagged findings with their plain reason and Keep, between the checkup and the clean-up cards', () => {
    state.scan = { kind: 'ok', data: findingsWith([fresh('Odd Helper')]) };
    render(tree());
    const block = newBlock()!;
    const cards = newCards();
    expect(cards).toHaveLength(1);
    expect(within(cards[0]).getByText('Odd Helper')).toBeInTheDocument();
    expect(within(cards[0]).getByText('wingman.scan.flag.orphan')).toBeInTheDocument();
    expect(within(cards[0]).getByRole('button', { name: 'wingman.scan.action.known' })).toBeInTheDocument();
    // Not recommended: no clean-up button, only Keep.
    expect(within(cards[0]).queryByRole('button', { name: /wingman\.scan\.(action\.uninstall|cleanup\.action)/ })).toBeNull();
    const order = [homeRegion('wingman.home.checkup.title'), block, recs()];
    expect(order[0].compareDocumentPosition(order[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(order[1].compareDocumentPosition(order[2]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(block).getByRole('button', { name: 'wingman.home.rec.seeAll' })).toBeInTheDocument();
  });

  it('does not render the block when nothing is unseen, nor for findings the service says were seen', () => {
    state.scan = { kind: 'ok', data: findingsWith([fresh('Seen Already', { unseen: false })]) };
    render(tree());
    expect(newBlock()).toBeNull();
  });

  it('shows an unseen finding that is also recommended once: marked new on its clean-up card, left out of the block', () => {
    state.scan = { kind: 'ok', data: findingsWith([], { items: FIXTURE_ITEMS.map(i => (i.key === hik.key ? { ...i, isNew: true, unseen: true } : i)) }) };
    render(tree());
    expect(recCard('HikCentral Lite').getByText('wingman.scan.tag.new')).toBeInTheDocument();
    expect(newBlock()).toBeNull();
    expect(screen.getAllByText('HikCentral Lite')).toHaveLength(1);
  });

  it('shows only the unseen ones in the block when others in the clean-up cards are new too', () => {
    state.scan = { kind: 'ok', data: findingsWith([fresh('Odd Helper')], { items: [...FIXTURE_ITEMS.map(i => (i.key === hik.key ? { ...i, isNew: true, unseen: true } : i)), fresh('Odd Helper')] }) };
    render(tree());
    expect(newCards().map(c => c.textContent)).toEqual([expect.stringContaining('Odd Helper')]);
    expect(within(newBlock()!).queryByText('HikCentral Lite')).toBeNull();
  });

  it('caps the block at a few and counts the rest in the body, never in the header', () => {
    state.scan = { kind: 'ok', data: findingsWith(['a', 'b', 'c', 'd', 'e'].map(k => fresh(`Odd ${k}`))) };
    render(tree());
    expect(newCards()).toHaveLength(3);
    expect(within(newBlock()!).getByText('wingman.home.new.more {"count":2}')).toBeInTheDocument();
    const header = newBlock()!.querySelector('h2, h3, [class*="header"]');
    expect(header?.textContent ?? '').not.toContain('wingman.home.new.more');
  });

  it('opens Scan on its New filter from See all', () => {
    state.scan = { kind: 'ok', data: findingsWith([fresh('Odd Helper')]) };
    render(tree());
    fireEvent.click(within(newBlock()!).getByRole('button', { name: 'wingman.home.rec.seeAll' }));
    expect(onNew).toHaveBeenCalledTimes(1);
  });

  it('keeps the block for the rest of the visit after the findings were shown, and drops it on the next visit', () => {
    const unseen = findingsWith([fresh('Odd Helper')]);
    state.scan = { kind: 'ok', data: unseen };
    const first = render(tree());
    expect(newBlock()).not.toBeNull();
    // The service now reports it seen; the visit still lists it.
    state.scan = { kind: 'ok', data: findingsWith([fresh('Odd Helper', { unseen: false })]) };
    first.rerender(tree());
    expect(within(newBlock()!).getByText('Odd Helper')).toBeInTheDocument();
    first.unmount();
    render(tree());
    expect(newBlock()).toBeNull();
  });

  it('adds a finding that arrives while the page is open, and tells the service about it', async () => {
    state.scan = { kind: 'ok', data: findingsWith([fresh('Odd Helper')]) };
    const view = render(tree());
    await waitFor(() => expect(api.markScanSeen).toHaveBeenCalledTimes(1));
    state.scan = { kind: 'ok', data: findingsWith([fresh('Odd Helper', { unseen: false }), fresh('Late Arrival')]) };
    view.rerender(tree());
    expect(newCards().map(c => c.textContent).join(' ')).toContain('Late Arrival');
    expect(newCards().map(c => c.textContent).join(' ')).toContain('Odd Helper');
    await waitFor(() => expect(api.markScanSeen).toHaveBeenCalledTimes(2));
    expect(api.markScanSeen).toHaveBeenNthCalledWith(1, ['Odd Helper']);
    expect(api.markScanSeen).toHaveBeenNthCalledWith(2, ['Late Arrival']);
  });

  it('tells the service once for the visit, with the keys of what it showed', async () => {
    state.scan = { kind: 'ok', data: findingsWith([fresh('Odd Helper')]) };
    const view = render(tree());
    await waitFor(() => expect(api.markScanSeen).toHaveBeenCalledTimes(1));
    expect(api.markScanSeen).toHaveBeenCalledWith(['Odd Helper']);
    view.rerender(tree());
    view.rerender(tree());
    expect(api.markScanSeen).toHaveBeenCalledTimes(1);
  });

  it('does not tell the service while the data failed to load or the window is hidden', async () => {
    state.scan = { kind: 'failed' };
    render(tree());
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    state.scan = { kind: 'ok', data: findingsWith([fresh('Odd Helper')]) };
    render(tree());
    await new Promise(r => setTimeout(r, 20));
    expect(api.markScanSeen).not.toHaveBeenCalled();
    visibility.mockRestore();
  });

  it('on an older service falls back to isNew, shows the block, and never calls the seen route', async () => {
    state.scan = { kind: 'ok', data: legacyScan() };
    render(tree());
    expect(screen.getByRole('region', { name: 'wingman.scan.tag.new' }).querySelectorAll('li[class*="recItem"]')).toHaveLength(1);
    await new Promise(r => setTimeout(r, 20));
    expect(api.markScanSeen).not.toHaveBeenCalled();
  });

  it('posts every item the block stands for, the ones behind "and N more" and the New-tagged clean-up cards, and nothing else', async () => {
    const items = [...FIXTURE_ITEMS.map(i => (i.key === hik.key ? { ...i, isNew: true, unseen: true } : i)), ...['a', 'b', 'c', 'd', 'e'].map(k => fresh(`Odd ${k}`))];
    state.scan = { kind: 'ok', data: findingsWith([], { items }) };
    render(tree());
    await waitFor(() => expect(api.markScanSeen).toHaveBeenCalledTimes(1));
    expect([...api.markScanSeen.mock.calls[0][0]].sort()).toEqual([hik.key, 'Odd a', 'Odd b', 'Odd c', 'Odd d', 'Odd e'].sort());
  });

  it('posts nothing while a clean-up job hides the block and the New tags', async () => {
    api.fetchCleanupJob.mockResolvedValue({ jobId: 'j1', state: 'running', actions: [{ key: 'x', action: 'uninstall', status: 'running' }] });
    forgetCleanupJob();
    state.scan = { kind: 'ok', data: findingsWith([fresh('Odd Helper')], { activeCleanupJobId: 'j1' }) };
    render(tree());
    await new Promise(r => setTimeout(r, 30));
    expect(newBlock()).toBeNull();
    expect(api.markScanSeen).not.toHaveBeenCalled();
  });

  it('reads a copy loaded while the window was hidden again before it posts anything', async () => {
    state.loadedHidden = true;
    state.scan = { kind: 'ok', data: findingsWith([fresh('Odd Helper')]) };
    const view = render(tree());
    await waitFor(() => expect(state.refresh).toHaveBeenCalled());
    expect(api.markScanSeen).not.toHaveBeenCalled();
    state.loadedHidden = false;
    view.rerender(tree());
    await waitFor(() => expect(api.markScanSeen).toHaveBeenCalledWith(['Odd Helper']));
  });

  it('titles the block with the plain New label on a service that does not track what was seen', () => {
    state.scan = { kind: 'ok', data: legacyScan() };
    render(tree());
    expect(screen.queryByRole('region', { name: 'wingman.home.new.title' })).toBeNull();
    expect(screen.getByRole('region', { name: 'wingman.scan.tag.new' })).toBeInTheDocument();
  });

  it('says in the Apps row what is new instead of vouching for the apps, with the same count as the block', () => {
    state.scan = { kind: 'ok', data: findingsWith([fresh('Odd Helper')], { items: FIXTURE_ITEMS.map(i => ({ ...i, recommended: undefined })).concat(fresh('Odd Helper')) }) };
    render(tree());
    expect(within(homeRegion('wingman.home.checkup.title')).getByText('wingman.home.checkup.apps.look {"count":1}')).toBeInTheDocument();
    expect(newCards()).toHaveLength(1);
  });
});
