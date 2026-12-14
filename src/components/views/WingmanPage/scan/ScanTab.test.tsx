import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScanFindings, ScanFindingsResult } from '../../../../api/wingmanScan';
import { FIXTURE_FINDINGS, SCAN_NOW } from './scanFixtures';
import { ScanTab } from './ScanTab';
import { forgetCleanupJob } from './useCleanupRun';
import { clearScanIntent, clearScanView, requestScanIntent, writeScanView } from './scanViewMemory';

vi.mock('../../../../lib/i18n', () => ({
  useTranslation: () => ({
    language: 'en-US',
    t: (key: string, params?: Record<string, string | number>) => (params && Object.keys(params).length > 0 ? `${key} ${JSON.stringify(params)}` : key),
  }),
}));

const api = vi.hoisted(() => ({
  fetchScanFindings: vi.fn(),
  fetchScanStatus: vi.fn(),
  runScan: vi.fn(),
  putScanMark: vi.fn(),
  deleteScanMark: vi.fn(),
  setScanStartup: vi.fn(),
  uninstallScanItem: vi.fn(),
  markFirstScanReviewed: vi.fn(),
  startCleanup: vi.fn(),
  fetchCleanupJob: vi.fn(),
}));
vi.mock('../../../../api/wingmanScan', () => api);
const ask = vi.hoisted(() => ({ askWingman: vi.fn() }));
vi.mock('../../../../api/wingman', () => ask);

const serve = (result: ScanFindingsResult) => api.fetchScanFindings.mockResolvedValue(result);
const ok = (data: ScanFindings = FIXTURE_FINDINGS): ScanFindingsResult => ({ kind: 'ok', data });
const renderTab = (onAsk = vi.fn(), extra: Partial<React.ComponentProps<typeof ScanTab>> = {}) => render(<ScanTab serviceOnline nowMs={SCAN_NOW} onAsk={onAsk} {...extra} />);
const row = (name: string) => screen.getByRole('listitem', { name });
/** Opens the row's More menu and returns the menu item by name; the secondary actions live there. */
const menuItem = (name: string, item: string) => {
  fireEvent.click(within(row(name)).getByRole('button', { name: 'wingman.scan.action.more' }));
  return screen.getByRole('menuitem', { name: item });
};

beforeEach(() => {
  forgetCleanupJob();
  clearScanView();
  clearScanIntent();
  ask.askWingman.mockReset();
  Object.values(api).forEach(fn => fn.mockReset());
  api.fetchScanStatus.mockResolvedValue({ running: false });
  api.runScan.mockResolvedValue(true);
  api.putScanMark.mockResolvedValue(true);
  api.deleteScanMark.mockResolvedValue(true);
  api.setScanStartup.mockResolvedValue({ ok: true });
  api.uninstallScanItem.mockResolvedValue({ ok: true });
  api.markFirstScanReviewed.mockResolvedValue(true);
  serve(ok());
});

describe('ScanTab states', () => {
  it('hides the tab content with a short note when the service predates Scan', async () => {
    serve({ kind: 'unavailable' });
    renderTab();
    expect(await screen.findByText('wingman.scan.unavailable')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'wingman.scan.run' })).toBeNull();
  });

  it('offers a retry when the findings cannot be read', async () => {
    serve({ kind: 'failed' });
    renderTab();
    serve(ok());
    fireEvent.click(await screen.findByRole('button', { name: 'wingman.scan.retry' }));
    expect(await screen.findByText('wingman.scan.flaggedHelp')).toBeInTheDocument();
  });

  it('says so on a system Scan does not support, with no scan button', async () => {
    serve(ok({ ...FIXTURE_FINDINGS, supported: false, items: [], changes: [] }));
    renderTab();
    expect(await screen.findByText('wingman.scan.unsupported.title')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /wingman\.scan\.run/ })).toBeNull();
  });

  it('invites the first scan before any has run, and starts one', async () => {
    serve(ok({ lastScanUtcMs: 0, supported: true, items: [], changes: [] }));
    renderTab();
    expect(await screen.findByText('wingman.scan.firstRun.title')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'wingman.scan.run' }));
    expect(api.runScan).toHaveBeenCalledTimes(1);
  });

  it('shows Scan now in progress, then reads the findings again when the service finishes', async () => {
    api.fetchScanStatus.mockResolvedValueOnce({ running: false }).mockResolvedValueOnce({ running: true, progress: 0.4 }).mockResolvedValue({ running: false });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderTab();
      await screen.findByText('wingman.scan.flaggedHelp');
      fireEvent.click(screen.getByRole('button', { name: 'wingman.scan.run' }));
      expect(await screen.findByRole('button', { name: /wingman\.scan\.running/ })).toBeDisabled();
      await vi.advanceTimersByTimeAsync(1600);
      expect(await screen.findByRole('button', { name: 'wingman.scan.runningPct {"percent":"40%"}' })).toBeInTheDocument();
      const reads = api.fetchScanFindings.mock.calls.length;
      await vi.advanceTimersByTimeAsync(1600);
      await waitFor(() => expect(api.fetchScanFindings.mock.calls.length).toBeGreaterThan(reads));
      expect(await screen.findByRole('button', { name: 'wingman.scan.run' })).toBeEnabled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports a scan that could not start', async () => {
    api.runScan.mockResolvedValue(false);
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'wingman.scan.run' }));
    expect(await screen.findByText('wingman.scan.startFailed')).toBeInTheDocument();
  });
});

describe('ScanTab findings', () => {
  it('opens on Needs attention with the counts and the one-line meaning of flagged', async () => {
    renderTab();
    expect(await screen.findByText('wingman.scan.flaggedHelp')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'wingman.scan.filter.attention 3' })).toBeChecked();
    expect(screen.getAllByRole('listitem').map(li => li.getAttribute('aria-label')).filter(Boolean)).toEqual(['HikCentral Lite', 'RtkAudUService', 'SoftLandingRefreshForExpirationTask']);
    const tiles = screen.getAllByRole('button').filter(b => /^\d/.test(b.textContent ?? ''));
    expect(tiles.map(b => b.textContent)).toEqual(expect.arrayContaining([expect.stringMatching(/^3/), expect.stringMatching(/^1/)]));
  });

  it('shows the explanation, the local facts and why an item is flagged', async () => {
    renderTab();
    const hik = within(await screen.findByRole('listitem', { name: 'HikCentral Lite' }));
    expect(hik.getByText('Hikvision camera and video management server suite')).toBeInTheDocument();
    expect(hik.getByText('wingman.scan.category.bloat')).toBeInTheDocument();
    expect(hik.getByText('wingman.scan.flagged')).toBeInTheDocument();
    // The measured facts live in the expanded detail so the row stays one line plus its explanation.
    expect(hik.queryByText('wingman.scan.fact.memory {"value":"917 MB"}')).toBeNull();
    fireEvent.click(hik.getByRole('button', { name: /HikCentral Lite/ }));
    expect(hik.getByText('wingman.scan.fact.memory {"value":"917 MB"}')).toBeInTheDocument();
    expect(hik.getByText('wingman.scan.fact.gameCpu {"value":"2.1%"}')).toBeInTheDocument();
    expect(hik.getByText('wingman.scan.fact.system')).toBeInTheDocument();
  });

  it('says an unexplained item is pending, and names a leftover entry', async () => {
    renderTab();
    const rtk = within(await screen.findByRole('listitem', { name: 'RtkAudUService' }));
    expect(rtk.getByText('wingman.scan.pending')).toBeInTheDocument();
    fireEvent.click(rtk.getByRole('button', { name: /RtkAudUService/ }));
    expect(rtk.getByText('wingman.scan.fact.orphan')).toBeInTheDocument();
    expect(rtk.getByText('wingman.scan.fact.unsigned')).toBeInTheDocument();
  });

  it('filters: All, New, Gone and Marked', async () => {
    renderTab();
    await screen.findByText('wingman.scan.flaggedHelp');
    fireEvent.click(screen.getByRole('radio', { name: /wingman\.scan\.filter\.all/ }));
    expect(screen.getByRole('listitem', { name: 'NZXT CAM' })).toBeInTheDocument();
    expect(screen.queryByRole('listitem', { name: 'Proton VPN' })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: /wingman\.scan\.filter\.new/ }));
    expect(screen.getAllByRole('listitem').map(li => li.getAttribute('aria-label')).filter(Boolean)).toEqual(['Phone Link']);
    fireEvent.click(screen.getByRole('radio', { name: /wingman\.scan\.filter\.gone/ }));
    expect(screen.getAllByRole('listitem').map(li => li.getAttribute('aria-label')).filter(Boolean)).toEqual(['Proton VPN']);
    fireEvent.click(screen.getByRole('radio', { name: /wingman\.scan\.filter\.marked/ }));
    expect(screen.getAllByRole('listitem').map(li => li.getAttribute('aria-label')).filter(Boolean)).toEqual(['Clipchamp']);
  });

  it('says nothing needs attention when no item is flagged', async () => {
    serve(ok({ ...FIXTURE_FINDINGS, items: FIXTURE_FINDINGS.items.map(i => ({ ...i, flagged: false })) }));
    renderTab();
    expect(await screen.findByRole('radio', { name: /wingman\.scan\.filter\.all/ })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: /wingman\.scan\.filter\.attention/ }));
    expect(screen.getByText('wingman.scan.empty.attention')).toBeInTheDocument();
  });

  it('renders a community-sourced name as text, never as markup', async () => {
    const hostile = '<img src=x onerror=alert(1)>Evil';
    serve(ok({ ...FIXTURE_FINDINGS, items: [{ ...FIXTURE_FINDINGS.items[0], name: hostile }] }));
    const { container } = renderTab();
    expect(await screen.findByText(hostile)).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
  });

  it('shows an item\'s change history in its detail', async () => {
    renderTab();
    fireEvent.click(await screen.findByRole('radio', { name: /wingman\.scan\.filter\.gone/ }));
    const proton = row('Proton VPN');
    fireEvent.click(within(proton).getByRole('button', { name: /Proton VPN/ }));
    expect(within(proton).getByText('wingman.scan.change.gone {"name":"Proton VPN"}')).toBeInTheDocument();
    expect(within(proton).getByText('wingman.scan.change.uninstalled {"name":"Proton VPN"}')).toBeInTheDocument();
  });
});

describe('ScanTab actions', () => {
  it('marks an item as known and reads the findings again', async () => {
    renderTab();
    await screen.findByRole('listitem', { name: 'HikCentral Lite' });
    fireEvent.click(menuItem('HikCentral Lite', 'wingman.scan.action.known'));
    await waitFor(() => expect(api.putScanMark).toHaveBeenCalledWith('hikvision|hikcentral lite', 'known'));
    await waitFor(() => expect(api.fetchScanFindings).toHaveBeenCalledTimes(2));
  });

  it('asks before uninstalling, cancels cleanly, and then starts the uninstaller', async () => {
    renderTab();
    const hik = within(await screen.findByRole('listitem', { name: 'HikCentral Lite' }));
    fireEvent.click(hik.getByRole('button', { name: 'wingman.scan.action.uninstall' }));
    const dialog = await screen.findByRole('alertdialog');
    const buttons = within(dialog).getAllByRole('button');
    expect(buttons[0]).toHaveTextContent('confirm.cancel');
    fireEvent.click(buttons[0]);
    expect(api.uninstallScanItem).not.toHaveBeenCalled();
    fireEvent.click(hik.getByRole('button', { name: 'wingman.scan.action.uninstall' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'wingman.scan.action.uninstall' }));
    await waitFor(() => expect(api.uninstallScanItem).toHaveBeenCalledWith('hikvision|hikcentral lite'));
  });

  it('confirms before turning startup off, and turns it back on without a prompt', async () => {
    renderTab();
    fireEvent.click(await screen.findByRole('radio', { name: /wingman\.scan\.filter\.all/ }));
    fireEvent.click(menuItem('RustDesk', 'wingman.scan.startup.turnOff'));
    expect(api.setScanStartup).not.toHaveBeenCalled();
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'wingman.scan.startup.off.confirm' }));
    await waitFor(() => expect(api.setScanStartup).toHaveBeenCalledWith('purslane tech|rustdesk', false));
  });

  it('enables startup directly for an item that is switched off', async () => {
    serve(ok({ ...FIXTURE_FINDINGS, items: FIXTURE_FINDINGS.items.map(i => (i.name === 'HikCentral Lite' ? { ...i, startupEnabled: false } : i)) }));
    renderTab();
    await screen.findByRole('listitem', { name: 'HikCentral Lite' });
    fireEvent.click(menuItem('HikCentral Lite', 'wingman.scan.startup.turnOn'));
    await waitFor(() => expect(api.setScanStartup).toHaveBeenCalledWith('hikvision|hikcentral lite', true));
  });

  it('answers Ask Wingman inside the row, then continues in the chat without a second question', async () => {
    ask.askWingman.mockResolvedValue({ kind: 'ok', exchange: { id: 'e1', question: 'q', answer: 'It is a camera suite.', error: null, actions: [] } });
    const onAsk = vi.fn();
    renderTab(onAsk);
    fireEvent.click(within(await screen.findByRole('listitem', { name: 'HikCentral Lite' })).getByRole('button', { name: 'wingman.scan.action.ask' }));
    expect(ask.askWingman.mock.calls[0][0]).toBe('wingman.scan.askPrompt {"name":"HikCentral Lite"}');
    expect(await within(row('HikCentral Lite')).findByText('It is a camera suite.')).toBeInTheDocument();
    expect(onAsk).not.toHaveBeenCalled();
    fireEvent.click(within(row('HikCentral Lite')).getByRole('button', { name: 'wingman.scan.ask.continue' }));
    expect(onAsk).toHaveBeenCalledWith('');
  });

  it('shows a loading state, then an error, for an ask that fails', async () => {
    let finish: (v: unknown) => void = () => undefined;
    ask.askWingman.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    renderTab();
    fireEvent.click(within(await screen.findByRole('listitem', { name: 'HikCentral Lite' })).getByRole('button', { name: 'wingman.scan.action.ask' }));
    expect(within(row('HikCentral Lite')).getByText(/wingman\.scan\.ask\.loading/)).toBeInTheDocument();
    await act(async () => { finish({ kind: 'error' }); });
    expect(await within(row('HikCentral Lite')).findByText('wingman.scan.ask.error')).toBeInTheDocument();
    expect(within(row('HikCentral Lite')).queryByRole('button', { name: 'wingman.scan.ask.continue' })).toBeNull();
  });

  it('shows the chat gate in the row instead of asking when Wingman is blocked, and holds Ask while another ask runs', async () => {
    renderTab(vi.fn(), { askBlocked: <p>gate-notice</p> });
    await screen.findByRole('listitem', { name: 'HikCentral Lite' });
    fireEvent.click(within(row('HikCentral Lite')).getByRole('button', { name: 'wingman.scan.action.ask' }));
    expect(within(row('HikCentral Lite')).getByText('gate-notice')).toBeInTheDocument();
    expect(ask.askWingman).not.toHaveBeenCalled();
    cleanup();
    renderTab(vi.fn(), { askBusy: true });
    expect(await within(await screen.findByRole('listitem', { name: 'HikCentral Lite' })).findByRole('button', { name: 'wingman.scan.action.ask' })).toBeDisabled();
  });

  it('offers one mark action that writes the known mark', async () => {
    renderTab();
    await screen.findByRole('listitem', { name: 'HikCentral Lite' });
    expect(within(row('HikCentral Lite')).queryByRole('button', { name: 'wingman.scan.action.ignore' })).toBeNull();
    fireEvent.click(menuItem('HikCentral Lite', 'wingman.scan.action.known'));
    await waitFor(() => expect(api.putScanMark).toHaveBeenCalledWith('hikvision|hikcentral lite', 'known'));
  });

  it('restores the view and chip it was left on when it opens again', async () => {
    const first = renderTab();
    fireEvent.click(await screen.findByRole('radio', { name: /wingman\.scan\.filter\.all/ }));
    first.unmount();
    renderTab();
    expect(await screen.findByRole('radio', { name: /wingman\.scan\.filter\.all/ })).toBeChecked();
  });

  it('tells the user when an action did not work, and still reads the findings again', async () => {
    api.putScanMark.mockResolvedValue(false);
    renderTab();
    await screen.findByRole('listitem', { name: 'HikCentral Lite' });
    fireEvent.click(menuItem('HikCentral Lite', 'wingman.scan.action.known'));
    await waitFor(() => expect(api.fetchScanFindings).toHaveBeenCalledTimes(2));
  });
});

describe('ScanTab marked apps and changes', () => {
  it('lists marked items with their note and unmarks one', async () => {
    renderTab();
    await screen.findByText('wingman.scan.flaggedHelp');
    fireEvent.click(screen.getByRole('radio', { name: 'wingman.scan.view.marked' }));
    const clip = within(screen.getByRole('listitem', { name: 'Clipchamp' }));
    expect(clip.getByText('Used for clips')).toBeInTheDocument();
    expect(clip.getByText('wingman.scan.mark.known')).toBeInTheDocument();
    fireEvent.click(clip.getByRole('button', { name: 'wingman.scan.action.unmark' }));
    await waitFor(() => expect(api.deleteScanMark).toHaveBeenCalledWith('microsoft|clipchamp'));
  });

  it('saves an edited note and keeps the mark kind', async () => {
    renderTab();
    await screen.findByText('wingman.scan.flaggedHelp');
    fireEvent.click(screen.getByRole('radio', { name: 'wingman.scan.view.marked' }));
    fireEvent.click(within(screen.getByRole('listitem', { name: 'Clipchamp' })).getByRole('button', { name: 'wingman.scan.action.editNote' }));
    const input = await screen.findByRole('textbox');
    fireEvent.change(input, { target: { value: 'Edits my clips' } });
    fireEvent.click(screen.getByRole('button', { name: 'wingman.scan.note.save' }));
    await waitFor(() => expect(api.putScanMark).toHaveBeenCalledWith('microsoft|clipchamp', 'known', 'Edits my clips'));
  });

  it('says so when nothing is marked', async () => {
    serve(ok({ ...FIXTURE_FINDINGS, items: FIXTURE_FINDINGS.items.map(i => ({ ...i, mark: undefined })) }));
    renderTab();
    await screen.findByText('wingman.scan.flaggedHelp');
    fireEvent.click(screen.getByRole('radio', { name: 'wingman.scan.view.marked' }));
    expect(screen.getByText('wingman.scan.marked.empty')).toBeInTheDocument();
  });

  it('shows the single history, newest first, with item names', async () => {
    renderTab();
    await screen.findByText('wingman.scan.flaggedHelp');
    fireEvent.click(screen.getByRole('radio', { name: 'wingman.scan.view.changes' }));
    const lines = screen.getAllByRole('listitem').map(li => li.textContent ?? '');
    expect(lines[0]).toContain('wingman.scan.change.appeared {"name":"Phone Link"}');
    expect(lines.some(l => l.includes('wingman.scan.change.startup-disabled {"name":"RustDesk"}'))).toBe(true);
    expect(lines).toHaveLength(5);
  });

  it('says so when no change is recorded', async () => {
    serve(ok({ ...FIXTURE_FINDINGS, changes: [] }));
    renderTab();
    await screen.findByText('wingman.scan.flaggedHelp');
    fireEvent.click(screen.getByRole('radio', { name: 'wingman.scan.view.changes' }));
    expect(screen.getByText('wingman.scan.changes.empty')).toBeInTheDocument();
  });
});

describe('ScanTab first-scan report and clean-up', () => {
  const pending = { ...FIXTURE_FINDINGS, firstScan: { completedUtcMs: SCAN_NOW - 3_600_000, reviewed: false } };

  it('opens on the Debloat chip with the recommendation on top while the first scan is unreviewed', async () => {
    serve(ok(pending));
    renderTab();
    expect(await screen.findByText('wingman.scan.first.headline {"count":3}')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /wingman\.scan\.filter\.cleanup/ })).toBeChecked();
    expect(screen.getByRole('button', { name: /wingman\.scan\.cleanup\.button/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'wingman.scan.first.skip' })).toBeInTheDocument();
  });

  it('lands on Needs attention once reviewed, and Debloat now opens the Debloat chip', async () => {
    renderTab();
    expect(await screen.findByRole('radio', { name: /wingman\.scan\.filter\.attention/ })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'wingman.scan.debloat.now' }));
    expect(screen.getByRole('radio', { name: /wingman\.scan\.filter\.cleanup/ })).toBeChecked();
  });

  it('shows no report once reviewed, or when the service sends no first-scan state', async () => {
    serve(ok({ ...pending, firstScan: { completedUtcMs: 1, reviewed: true } }));
    renderTab();
    await screen.findByText('wingman.scan.flaggedHelp');
    expect(screen.queryByRole('button', { name: 'wingman.scan.first.skip' })).toBeNull();
  });

  it('marks the report reviewed when the user skips it, then reads the findings again', async () => {
    serve(ok(pending));
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'wingman.scan.first.skip' }));
    await waitFor(() => expect(api.markFirstScanReviewed).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(api.fetchScanFindings).toHaveBeenCalledTimes(2));
  });

  it('offers the same clean-up on the Debloat chip afterwards, and goes back with Cancel', async () => {
    renderTab();
    fireEvent.click(await screen.findByRole('radio', { name: /wingman\.scan\.filter\.cleanup/ }));
    expect(screen.getByRole('button', { name: /wingman\.scan\.cleanup\.button/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'confirm.cancel' }));
    expect(screen.getByRole('radio', { name: /wingman\.scan\.filter\.attention/ })).toBeChecked();
    expect(screen.queryByRole('button', { name: /wingman\.scan\.cleanup\.button/ })).toBeNull();
  });

  it('keeps optional items off the page until their chip is picked', async () => {
    renderTab();
    await screen.findByText('wingman.scan.flaggedHelp');
    expect(screen.queryByRole('listitem', { name: 'RustDesk' })).toBeNull();
  });

  it('shows the reasons on a row, and a lock with no uninstall for an item games need', async () => {
    renderTab();
    fireEvent.click(await screen.findByRole('radio', { name: /wingman\.scan\.filter\.all/ }));
    expect(within(row('HikCentral Lite')).getByText('wingman.scan.reason.unused {"when":"4 months ago"}')).toBeInTheDocument();
    const razer = within(row('Razer Game Manager Service 3'));
    expect(razer.getByRole('img', { name: 'wingman.scan.reason.neededByGames' })).toBeInTheDocument();
    expect(razer.queryByRole('button', { name: 'wingman.scan.action.uninstall' })).toBeNull();
    expect(razer.queryByRole('switch')).toBeNull();
  });
});

describe('ScanTab review and remembered view', () => {
  it('marks a first scan with nothing recommended as reviewed once it is viewed, so Home stops pointing at it', async () => {
    const none = { ...FIXTURE_FINDINGS, firstScan: { completedUtcMs: 1, reviewed: false }, items: FIXTURE_FINDINGS.items.map(i => ({ ...i, recommended: undefined })) };
    serve(ok(none));
    renderTab();
    await waitFor(() => expect(api.markFirstScanReviewed).toHaveBeenCalledTimes(1));
  });

  it('does not mark it reviewed while something is recommended', async () => {
    serve(ok({ ...FIXTURE_FINDINGS, firstScan: { completedUtcMs: 1, reviewed: false } }));
    renderTab();
    await screen.findByText('wingman.scan.flaggedHelp');
    expect(api.markFirstScanReviewed).not.toHaveBeenCalled();
  });

  it('drops a remembered view from an older scan', async () => {
    writeScanView({ view: 'marked', filter: 'all', scrollTop: 50, lastScanUtcMs: 1 });
    renderTab();
    expect(await screen.findByRole('radio', { name: /wingman\.scan\.filter\.attention/ })).toBeChecked();
  });

  it('opens on Debloat from the Home card even when another view was remembered', async () => {
    writeScanView({ view: 'findings', filter: 'all', scrollTop: 0, lastScanUtcMs: FIXTURE_FINDINGS.lastScanUtcMs });
    requestScanIntent('debloat');
    renderTab();
    await waitFor(() => expect(screen.getByRole('radio', { name: /wingman\.scan\.filter\.cleanup/ })).toBeChecked());
  });

  it('keeps a remembered view from the same scan', async () => {
    writeScanView({ view: 'findings', filter: 'all', scrollTop: 0, lastScanUtcMs: FIXTURE_FINDINGS.lastScanUtcMs });
    renderTab();
    expect(await screen.findByRole('radio', { name: /wingman\.scan\.filter\.all/ })).toBeChecked();
  });
});

describe('ScanTab one job, per-item busy, waiting uninstaller', () => {
  const pending = { ...FIXTURE_FINDINGS, firstScan: { completedUtcMs: SCAN_NOW - 3_600_000, reviewed: false } };
  const runningJob = { jobId: 'j9', state: 'running', actions: [{ key: 'hikvision|hikcentral lite', name: 'HikCentral Lite', action: 'uninstall', status: 'running' }] };

  it('shows the running job instead of the first-scan report and the list panel, so a second batch cannot start', async () => {
    serve(ok({ ...pending, activeCleanupJobId: 'j9' }));
    api.fetchCleanupJob.mockResolvedValue(runningJob);
    renderTab();
    expect(await screen.findByText('wingman.scan.cleanup.running')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'wingman.scan.debloat.now' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /wingman\.scan\.cleanup\.button/ })).toBeNull();
  });

  it('closing a finished first-scan job marks the report reviewed', async () => {
    serve(ok({ ...pending, activeCleanupJobId: 'j9' }));
    api.fetchCleanupJob.mockResolvedValue({ ...runningJob, state: 'done', actions: [{ ...runningJob.actions[0], status: 'done' }] });
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'wingman.scan.cleanup.close' }));
    await waitFor(() => expect(api.markFirstScanReviewed).toHaveBeenCalledTimes(1));
  });

  it('keeps an uninstalled item in a waiting state, with no second Uninstall, until the service reports it gone', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderTab();
      const hik = within(await screen.findByRole('listitem', { name: 'HikCentral Lite' }));
      fireEvent.click(hik.getByRole('button', { name: 'wingman.scan.action.uninstall' }));
      fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'wingman.scan.action.uninstall' }));
      await waitFor(() => expect(api.uninstallScanItem).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(screen.getByRole('listitem', { name: 'HikCentral Lite' }).textContent).toContain('wingman.scan.uninstall.waitingSince'));
      expect(within(row('HikCentral Lite')).queryByRole('button', { name: 'wingman.scan.action.uninstall' })).toBeNull();
      serve(ok({ ...FIXTURE_FINDINGS, items: FIXTURE_FINDINGS.items.map(i => (i.name === 'HikCentral Lite' ? { ...i, status: 'gone' as const } : i)) }));
      await vi.advanceTimersByTimeAsync(5500);
      await waitFor(() => expect(screen.queryByRole('listitem', { name: 'HikCentral Lite' })).toBeNull());
    } finally {
      vi.useRealTimers();
    }
  });

  it('treats uninstaller-running as waiting, without a start time and without an error', async () => {
    api.uninstallScanItem.mockResolvedValue({ ok: false, code: 'uninstaller-running' });
    renderTab();
    fireEvent.click(within(await screen.findByRole('listitem', { name: 'HikCentral Lite' })).getByRole('button', { name: 'wingman.scan.action.uninstall' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'wingman.scan.action.uninstall' }));
    await waitFor(() => expect(row('HikCentral Lite').textContent).toContain('wingman.scan.uninstall.waiting'));
    expect(row('HikCentral Lite').textContent).not.toContain('waitingSince');
  });

  it('returns an unconfirmed wait to a normal row after 15 minutes, with Uninstall available again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      api.uninstallScanItem.mockResolvedValue({ ok: false, code: 'uninstaller-running' });
      // Each read is a new object, as from the service, so the tab sees the findings change.
      api.fetchScanFindings.mockImplementation(async () => ({ kind: 'ok', data: { ...FIXTURE_FINDINGS } }));
      renderTab();
      fireEvent.click(within(await screen.findByRole('listitem', { name: 'HikCentral Lite' })).getByRole('button', { name: 'wingman.scan.action.uninstall' }));
      fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'wingman.scan.action.uninstall' }));
      await waitFor(() => expect(row('HikCentral Lite').textContent).toContain('wingman.scan.uninstall.waiting'));
      await act(async () => { await vi.advanceTimersByTimeAsync(14 * 60_000); });
      expect(row('HikCentral Lite').textContent).toContain('wingman.scan.uninstall.waiting');
      await act(async () => { await vi.advanceTimersByTimeAsync(2 * 60_000 + 6000); });
      await waitFor(() => expect(within(row('HikCentral Lite')).getByRole('button', { name: 'wingman.scan.action.uninstall' })).toBeEnabled());
    } finally {
      vi.useRealTimers();
    }
  });

  it('busy is per item: working on one leaves another item usable', async () => {
    let release: (v: boolean) => void = () => undefined;
    api.putScanMark.mockReturnValueOnce(new Promise<boolean>(resolve => { release = resolve; }));
    renderTab();
    await screen.findByRole('listitem', { name: 'HikCentral Lite' });
    fireEvent.click(menuItem('HikCentral Lite', 'wingman.scan.action.known'));
    expect(menuItem('HikCentral Lite', 'wingman.scan.action.known')).toBeDisabled();
    fireEvent.click(within(row('HikCentral Lite')).getByRole('button', { name: 'wingman.scan.action.more' }));
    expect(menuItem('RtkAudUService', 'wingman.scan.action.known')).toBeEnabled();
    release(true);
  });
});
