import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScanFindings, ScanFindingsResult } from '../../../../api/wingmanScan';
import { FIXTURE_FINDINGS, SCAN_NOW } from './scanFixtures';
import { ScanTab } from './ScanTab';
import { forgetCleanupJob } from './useCleanupRun';
import { resetScanFindingsStore } from './scanFindingsStore';
import { clearScanIntent, clearScanView, requestScanIntent, writeScanView } from './scanViewMemory';

vi.mock('../../../../lib/i18n', () => ({
  useTranslation: () => ({
    language: 'en-US',
    t: (key: string, params?: Record<string, string | number>) => (params && Object.keys(params).length > 0 ? `${key} ${JSON.stringify(params)}` : key),
  }),
}));

const toast = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('../../../common/Toast/Toast', async importOriginal => ({ ...(await importOriginal<object>()), useToastSafe: () => ({ push: toast.push }) }));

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
  markScanSeen: vi.fn(),
  scanSeenSupported: vi.fn(),
}));
vi.mock('../../../../api/wingmanScan', () => ({ ...api, seenKeyPostable: (k: string) => k.length > 0 && k.length <= 512 }));
const ask = vi.hoisted(() => ({ askWingman: vi.fn() }));
vi.mock('../../../../api/wingman', () => ask);

const serve = (result: ScanFindingsResult) => api.fetchScanFindings.mockResolvedValue(result);
const ok = (data: ScanFindings = FIXTURE_FINDINGS): ScanFindingsResult => ({ kind: 'ok', data });
const renderTab = (onAsk = vi.fn(), extra: Partial<React.ComponentProps<typeof ScanTab>> = {}) => render(<ScanTab serviceOnline nowMs={SCAN_NOW} onAsk={onAsk} {...extra} />);
/** The chips only render once the findings are on screen. */
const ready = () => screen.findByRole('radio', { name: /wingman\.scan\.filter\.all/ });
const row = (name: string) => screen.getByRole('listitem', { name });
/** Opens the row's More menu and returns the menu item by name; the secondary actions live there. */
const menuItem = (name: string, item: string) => {
  fireEvent.click(within(row(name)).getByRole('button', { name: 'wingman.scan.action.more' }));
  return screen.getByRole('menuitem', { name: item });
};

beforeEach(() => {
  forgetCleanupJob();
  toast.push.mockReset();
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
  api.markScanSeen.mockResolvedValue({ result: 'ok', unmarked: [] });
  api.scanSeenSupported.mockReturnValue(true);
  resetScanFindingsStore();
  serve(ok());
});

describe('ScanTab states', () => {
  it('hides the tab content with a short note when the service predates Scan', async () => {
    serve({ kind: 'unavailable' });
    renderTab();
    expect(await screen.findByText('wingman.scan.unavailable')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /wingman\.hero\./ })).toBeNull();
  });

  it('offers a retry when the findings cannot be read', async () => {
    serve({ kind: 'failed' });
    renderTab();
    serve(ok());
    fireEvent.click(await screen.findByRole('button', { name: 'wingman.scan.retry' }));
    expect(await ready()).toBeInTheDocument();
  });

  it('says so on a system Scan does not support, with no scan button', async () => {
    serve(ok({ ...FIXTURE_FINDINGS, supported: false, items: [], changes: [] }));
    renderTab();
    expect(await screen.findByText('wingman.scan.unsupported.title')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /wingman\.hero\./ })).toBeNull();
  });

  it('words a clear result for the apps only, never as the whole PC being in good shape', async () => {
    serve(ok({ ...FIXTURE_FINDINGS, items: FIXTURE_FINDINGS.items.map(i => ({ ...i, recommended: undefined })) }));
    renderTab();
    expect(await screen.findByText('wingman.hero.clear.scopedTitle')).toBeInTheDocument();
    expect(screen.getByText('wingman.hero.clear.sub.other {"count":"9"}')).toBeInTheDocument();
  });

  it('gives no verdict when Wingman Pro did not judge the apps', async () => {
    serve(ok({ ...FIXTURE_FINDINGS, items: FIXTURE_FINDINGS.items.map(i => ({ ...i, recommended: undefined, explainState: 'unavailable' as const, explainReason: 'not-entitled' })) }));
    renderTab();
    expect(await screen.findByText('wingman.hero.locked.title')).toBeInTheDocument();
    expect(screen.queryByText(/wingman\.hero\.clear/)).toBeNull();
  });

  it('says how many apps Wingman is still looking at, with the real count', async () => {
    serve(ok({ ...FIXTURE_FINDINGS, items: FIXTURE_FINDINGS.items.map(i => ({ ...i, recommended: undefined, explainState: 'pending' as const, explainReason: 'queued' })) }));
    renderTab();
    expect(await screen.findByText('wingman.hero.looking.sub.other {"count":"9"}')).toBeInTheDocument();
  });

  it('shows the partial clean-up result once, in the hero', async () => {
    api.startCleanup.mockResolvedValue({ jobId: 'j1' });
    api.fetchCleanupJob.mockResolvedValue({ jobId: 'j1', state: 'done', actions: [{ key: 'hikvision|hikcentral lite', action: 'uninstall', status: 'done' }, { key: 'nzxt|cam', action: 'stop', status: 'failed' }] });
    serve(ok({ ...FIXTURE_FINDINGS, firstScan: { completedUtcMs: SCAN_NOW - 3_600_000, reviewed: false } }));
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: /wingman\.scan\.cleanup\.button/ }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'wingman.scan.cleanup.confirm.ok' }));
    await waitFor(() => expect(screen.getAllByText('wingman.scan.cleanup.result.failedNext')).toHaveLength(1));
  });

  it('invites the first scan before any has run, and starts one', async () => {
    serve(ok({ lastScanUtcMs: 0, supported: true, items: [], changes: [] }));
    renderTab();
    expect(await screen.findByText('wingman.hero.never.title')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'wingman.hero.never.button' }));
    expect(api.runScan).toHaveBeenCalledTimes(1);
  });

  it('shows the check in progress, then reads the findings again when the service finishes', async () => {
    api.fetchScanStatus.mockResolvedValueOnce({ running: false }).mockResolvedValueOnce({ running: true, progress: 0.4 }).mockResolvedValue({ running: false });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderTab();
      await ready();
      fireEvent.click(screen.getByRole('button', { name: /wingman\.hero\.again/ }));
      expect(api.runScan).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1600);
      expect(await screen.findByText('wingman.hero.checking.title')).toBeInTheDocument();
      expect(screen.getByText('wingman.hero.checking.progress {"percent":"40%"}')).toBeInTheDocument();
      const reads = api.fetchScanFindings.mock.calls.length;
      await vi.advanceTimersByTimeAsync(1600);
      await waitFor(() => expect(api.fetchScanFindings.mock.calls.length).toBeGreaterThan(reads));
      expect(await screen.findByRole('button', { name: /wingman\.hero\.again/ })).toBeEnabled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports a scan that could not start', async () => {
    api.runScan.mockResolvedValue(false);
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: /wingman\.hero\.again/ }));
    expect(await screen.findByText('wingman.scan.startFailed')).toBeInTheDocument();
  });
});

describe('ScanTab refused scan while a clean-up runs', () => {
  it('uses the clean-up-running wording when a clean-up is known to be active', async () => {
    api.runScan.mockResolvedValue(false);
    api.fetchCleanupJob.mockResolvedValue({ jobId: 'j1', state: 'running', actions: [{ key: 'a', action: 'uninstall', status: 'running' }] });
    serve(ok({ ...FIXTURE_FINDINGS, activeCleanupJobId: 'j1' }));
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: /wingman\.hero\.again/ }));
    expect(await screen.findByText('wingman.scan.code.cleanup-running')).toBeInTheDocument();
    expect(screen.queryByText('wingman.scan.startFailed')).toBeNull();
  });
});

describe('ScanTab findings', () => {
  it('opens on Worth a look with the counts, and a plain summary instead of stat tiles', async () => {
    renderTab();
    await ready();
    expect(screen.getByRole('radio', { name: 'wingman.scan.filter.attention 3' })).toBeChecked();
    expect(screen.getAllByRole('listitem').map(li => li.getAttribute('aria-label')).filter(Boolean)).toEqual(['HikCentral Lite', 'RtkAudUService', 'SoftLandingRefreshForExpirationTask']);
    expect(screen.getByText(/wingman\.scan\.summary\.(one|other) /)).toBeInTheDocument();
    expect(screen.getByText('wingman.scan.summary.new {"count":1}', { exact: false })).toBeInTheDocument();
  });

  it('puts Clean up first and shows a chip for New, Gone and Kept only when something is behind it', async () => {
    renderTab();
    await ready();
    const labels = screen.getAllByRole('radio').map(r => r.getAttribute('aria-label') ?? r.textContent);
    expect(labels[0]).toMatch(/filter\.cleanup/);
    serve(ok({ ...FIXTURE_FINDINGS, items: FIXTURE_FINDINGS.items.map(i => ({ ...i, isNew: false, status: 'present' as const, mark: undefined, recommended: undefined, flagged: false })), changes: [] }));
    cleanup();
    renderTab();
    await ready();
    expect(screen.getAllByRole('radio')).toHaveLength(1);
    expect(screen.queryByRole('radio', { name: /filter\.(bloat|suspicious)/ })).toBeNull();
  });

  it('shows the explanation, one plain verdict and the local facts', async () => {
    renderTab();
    const hik = within(await screen.findByRole('listitem', { name: 'HikCentral Lite' }));
    expect(hik.getByText('Hikvision camera and video management server suite')).toBeInTheDocument();
    expect(hik.getByText('wingman.scan.verdict.notNeeded')).toBeInTheDocument();
    expect(hik.queryByText('wingman.scan.flagged')).toBeNull();
    // The measured facts live in the expanded detail so the row stays one line plus its explanation.
    expect(hik.queryByText('wingman.scan.fact.memory {"value":"917 MB"}')).toBeNull();
    fireEvent.click(hik.getByRole('button', { name: /HikCentral Lite/ }));
    expect(hik.getByText('wingman.scan.fact.memory {"value":"917 MB"}')).toBeInTheDocument();
    expect(hik.getByText('wingman.scan.fact.gameCpu {"value":"2.1%"}')).toBeInTheDocument();
    expect(hik.getByText('wingman.scan.fact.system')).toBeInTheDocument();
  });

  it('never shows an explanation-pending state for an unexplained item, and names a leftover entry', async () => {
    renderTab();
    const rtk = within(await screen.findByRole('listitem', { name: 'RtkAudUService' }));
    expect(rtk.queryByText('wingman.scan.pending')).toBeNull();
    expect(rtk.getByText('wingman.scan.verdict.lookAt')).toBeInTheDocument();
    fireEvent.click(rtk.getByRole('button', { name: /RtkAudUService/ }));
    expect(rtk.getByText('wingman.scan.fact.orphan')).toBeInTheDocument();
    expect(rtk.getByText('wingman.scan.fact.unsigned')).toBeInTheDocument();
  });

  it('filters: All, New, Gone and Marked', async () => {
    renderTab();
    await ready();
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

  it.each([
    ['queued', 'wingman.scan.looking'],
    ['failed', 'wingman.scan.lookupRetry'],
    ['deferred', 'wingman.scan.lookupRetry'],
  ])('says Wingman is looking only for a pending item (%s)', async (reason, text) => {
    serve(ok({ ...FIXTURE_FINDINGS, items: FIXTURE_FINDINGS.items.map(i => (i.name === 'RtkAudUService' ? { ...i, explainState: 'pending' as const, explainReason: reason } : i)) }));
    renderTab();
    expect(await within(await screen.findByRole('listitem', { name: 'RtkAudUService' })).findByText(text)).toBeInTheDocument();
  });

  it('shows plain local facts, never a pending line, for an unavailable lookup or a service that sends no state', async () => {
    serve(ok({ ...FIXTURE_FINDINGS, items: FIXTURE_FINDINGS.items.map(i => (i.name === 'RtkAudUService' ? { ...i, explainState: 'unavailable' as const, explainReason: 'not-entitled' } : i)) }));
    renderTab();
    const rtk = await screen.findByRole('listitem', { name: 'RtkAudUService' });
    expect(within(rtk).queryByText(/wingman\.scan\.looking|wingman\.scan\.lookupRetry/)).toBeNull();
  });

  it('leads a task with what it is and keeps its technical name as small secondary text', async () => {
    renderTab();
    const task = within(await screen.findByRole('listitem', { name: 'SoftLandingRefreshForExpirationTask' }));
    expect(task.getByText('Windows tips and promotion refresh task')).toBeInTheDocument();
    expect(task.getByText('SoftLandingRefreshForExpirationTask')).toBeInTheDocument();
    const rtk = within(screen.getByRole('listitem', { name: 'RtkAudUService' }));
    expect(rtk.getByText('wingman.scan.describe.startup.unknown')).toBeInTheDocument();
  });

  it('drops the Worth a look chip and lands on All when no item is flagged', async () => {
    serve(ok({ ...FIXTURE_FINDINGS, items: FIXTURE_FINDINGS.items.map(i => ({ ...i, flagged: false })) }));
    renderTab();
    expect(await ready()).toBeChecked();
    expect(screen.queryByRole('radio', { name: /filter\.attention/ })).toBeNull();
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
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'wingman.scan.link.kept {"count":1}' }));
    const clip = within(screen.getByRole('listitem', { name: 'Clipchamp' }));
    expect(clip.getByText('Used for clips')).toBeInTheDocument();
    expect(clip.getByText('wingman.scan.mark.known')).toBeInTheDocument();
    fireEvent.click(clip.getByRole('button', { name: 'wingman.scan.action.unmark' }));
    await waitFor(() => expect(api.deleteScanMark).toHaveBeenCalledWith('microsoft|clipchamp'));
  });

  it('saves an edited note and keeps the mark kind', async () => {
    renderTab();
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'wingman.scan.link.kept {"count":1}' }));
    fireEvent.click(within(screen.getByRole('listitem', { name: 'Clipchamp' })).getByRole('button', { name: 'wingman.scan.action.editNote' }));
    const input = await screen.findByRole('textbox');
    fireEvent.change(input, { target: { value: 'Edits my clips' } });
    fireEvent.click(screen.getByRole('button', { name: 'wingman.scan.note.save' }));
    await waitFor(() => expect(api.putScanMark).toHaveBeenCalledWith('microsoft|clipchamp', 'known', 'Edits my clips'));
  });

  it('hides the kept link when nothing is marked', async () => {
    serve(ok({ ...FIXTURE_FINDINGS, items: FIXTURE_FINDINGS.items.map(i => ({ ...i, mark: undefined })) }));
    renderTab();
    await ready();
    expect(screen.queryByRole('button', { name: /wingman\.scan\.link\.kept/ })).toBeNull();
  });

  it('shows the single history, newest first, with item names', async () => {
    renderTab();
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'wingman.scan.view.changes' }));
    const lines = screen.getAllByRole('listitem').map(li => li.textContent ?? '').filter(l => l.includes('wingman.scan.change.'));
    expect(lines[0]).toContain('wingman.scan.change.appeared {"name":"Phone Link"}');
    expect(lines.some(l => l.includes('wingman.scan.change.startup-disabled {"name":"RustDesk"}'))).toBe(true);
    expect(lines).toHaveLength(5);
  });

  it('says so when no change is recorded', async () => {
    serve(ok({ ...FIXTURE_FINDINGS, changes: [] }));
    renderTab();
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'wingman.scan.view.changes' }));
    expect(screen.getByText('wingman.scan.changes.empty')).toBeInTheDocument();
  });
});

describe('ScanTab first-scan report and clean-up', () => {
  const pending = { ...FIXTURE_FINDINGS, firstScan: { completedUtcMs: SCAN_NOW - 3_600_000, reviewed: false } };

  it('opens on the Clean up chip with the recommendation on top while the first scan is unreviewed', async () => {
    serve(ok(pending));
    renderTab();
    expect(await screen.findByRole('radio', { name: /wingman\.scan\.filter\.cleanup/ })).toBeChecked();
    expect(screen.getByRole('button', { name: /wingman\.scan\.cleanup\.button/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'wingman.scan.first.skip' })).toBeInTheDocument();
  });

  describe('Keep in the clean-up list', () => {
    const keepIn = (name: string) => fireEvent.click(within(screen.getByRole('listitem', { name })).getByRole('button', { name: 'wingman.scan.action.known' }));
    const marked = (keys: string[]): ScanFindings => ({ ...pending, items: pending.items.map(i => (keys.includes(i.key) ? { ...i, mark: { mark: 'known' as const, markedUtcMs: 1 } } : i)) });

    it('writes the mark and drops the row, the count and the selected total at once', async () => {
      let release: (v: boolean) => void = () => undefined;
      api.putScanMark.mockReturnValue(new Promise<boolean>(r => { release = r; }));
      serve(ok(pending));
      renderTab();
      await screen.findByRole('button', { name: /wingman\.scan\.cleanup\.button \{"count":3\}/ });
      keepIn('HikCentral Lite');
      expect(api.putScanMark).toHaveBeenCalledWith('hikvision|hikcentral lite', 'known');
      expect(screen.queryByRole('listitem', { name: 'HikCentral Lite' })).toBeNull();
      expect(screen.getByRole('button', { name: /wingman\.scan\.cleanup\.button \{"count":2\}/ })).toBeInTheDocument();
      expect(screen.getByRole('radio', { name: /wingman\.scan\.filter\.cleanup 2/ })).toBeInTheDocument();
      serve(ok(marked(['hikvision|hikcentral lite'])));
      release(true);
      await waitFor(() => expect(screen.queryByRole('listitem', { name: 'HikCentral Lite' })).toBeNull());
    });

    it('keeps the row hidden after a good write until the service shows the mark, even if a stale read lands', async () => {
      serve(ok(pending));
      renderTab();
      await screen.findByRole('listitem', { name: 'HikCentral Lite' });
      keepIn('HikCentral Lite');
      await waitFor(() => expect(api.putScanMark).toHaveBeenCalled());
      await waitFor(() => expect(api.fetchScanFindings.mock.calls.length).toBeGreaterThan(1));
      expect(screen.queryByRole('listitem', { name: 'HikCentral Lite' })).toBeNull();
      expect(screen.getByRole('button', { name: /wingman\.scan\.cleanup\.button \{"count":2\}/ })).toBeInTheDocument();
    });

    it('does not mark the first scan reviewed from the temporary hide', async () => {
      const onlyOne: ScanFindings = { ...pending, items: pending.items.map(i => (i.recommended != null && i.key !== 'hikvision|hikcentral lite' ? { ...i, recommended: undefined, flagged: false } : i)) };
      serve(ok(onlyOne));
      renderTab();
      await screen.findByRole('listitem', { name: 'HikCentral Lite' });
      keepIn('HikCentral Lite');
      await waitFor(() => expect(api.putScanMark).toHaveBeenCalled());
      expect(api.markFirstScanReviewed).not.toHaveBeenCalled();
    });

    it('puts the row back when the mark could not be written', async () => {
      api.putScanMark.mockResolvedValue(false);
      serve(ok(pending));
      renderTab();
      await screen.findByRole('listitem', { name: 'HikCentral Lite' });
      keepIn('HikCentral Lite');
      expect(await screen.findByRole('listitem', { name: 'HikCentral Lite' })).toBeInTheDocument();
    });

    it('falls to the all-clear view when the last one is kept', async () => {
      const all = ['hikvision|hikcentral lite', ...pending.items.filter(i => i.name !== 'HikCentral Lite' && i.recommended != null).map(i => i.key)];
      api.putScanMark.mockImplementation(async () => { serve(ok(marked(all))); return true; });
      serve(ok(pending));
      renderTab();
      await screen.findByRole('listitem', { name: 'HikCentral Lite' });
      for (const name of ['HikCentral Lite', 'SoftLandingRefreshForExpirationTask', 'NZXT CAM']) keepIn(name);
      await waitFor(() => expect(screen.queryByRole('radio', { name: /wingman\.scan\.filter\.cleanup/ })).toBeNull());
      expect(screen.getByText('wingman.hero.clear.scopedTitle')).toBeInTheDocument();
    });
  });

  it('lands on Needs attention once reviewed, and the hero Clean up button opens the Clean up chip', async () => {
    renderTab();
    expect(await screen.findByRole('radio', { name: /wingman\.scan\.filter\.attention/ })).toBeChecked();
    fireEvent.click(await screen.findByRole('button', { name: 'wingman.hero.cleanup' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: /wingman\.scan\.filter\.cleanup/ })).toBeChecked());
  });

  it('shows no report once reviewed, or when the service sends no first-scan state', async () => {
    serve(ok({ ...pending, firstScan: { completedUtcMs: 1, reviewed: true } }));
    renderTab();
    await ready();
    expect(screen.queryByRole('button', { name: 'wingman.scan.first.skip' })).toBeNull();
  });

  it('marks the report reviewed when the user skips it, then reads the findings again', async () => {
    serve(ok(pending));
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'wingman.scan.first.skip' }));
    await waitFor(() => expect(api.markFirstScanReviewed).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(api.fetchScanFindings).toHaveBeenCalledTimes(2));
  });

  it('offers the same clean-up on the Clean up chip afterwards, and goes back with Cancel', async () => {
    renderTab();
    fireEvent.click(await screen.findByRole('radio', { name: /wingman\.scan\.filter\.cleanup/ }));
    expect(screen.getByRole('button', { name: /wingman\.scan\.cleanup\.button/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'confirm.cancel' }));
    expect(screen.getByRole('radio', { name: /wingman\.scan\.filter\.attention/ })).toBeChecked();
    expect(screen.queryByRole('button', { name: /wingman\.scan\.cleanup\.button/ })).toBeNull();
  });

  it('keeps optional items off the page until their chip is picked', async () => {
    renderTab();
    await ready();
    expect(screen.queryByRole('listitem', { name: 'RustDesk' })).toBeNull();
  });

  it('shows the reasons on a row, and a lock with no uninstall for an item games need', async () => {
    renderTab();
    fireEvent.click(await screen.findByRole('radio', { name: /wingman\.scan\.filter\.all/ }));
    expect(within(await screen.findByRole('listitem', { name: 'HikCentral Lite' })).getByText('wingman.scan.reason.unused {"when":"4 months ago"}')).toBeInTheDocument();
    const razer = within(await screen.findByRole('listitem', { name: 'Razer Game Manager Service 3' }));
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
    await ready();
    expect(api.markFirstScanReviewed).not.toHaveBeenCalled();
  });

  it('drops a remembered view from an older scan', async () => {
    writeScanView({ view: 'marked', filter: 'all', scrollTop: 50, lastScanUtcMs: 1 });
    renderTab();
    expect(await screen.findByRole('radio', { name: /wingman\.scan\.filter\.attention/ })).toBeChecked();
  });

  it('opens on Clean up from the Home card even when another view was remembered', async () => {
    writeScanView({ view: 'findings', filter: 'all', scrollTop: 0, lastScanUtcMs: FIXTURE_FINDINGS.lastScanUtcMs });
    requestScanIntent('cleanup');
    renderTab();
    await waitFor(() => expect(screen.getByRole('radio', { name: /wingman\.scan\.filter\.cleanup/ })).toBeChecked());
  });

  const HIK = 'hikvision|hikcentral lite';
  const RTK = 'unknown|rtkauduservice';
  const withUnseen = (...keys: string[]): ScanFindings => ({ ...FIXTURE_FINDINGS, items: FIXTURE_FINDINGS.items.map(i => (keys.includes(i.key) ? { ...i, unseen: true } : { ...i, unseen: false })) });

  it('opens on the New chip from the Home block when something is new, over a remembered view', async () => {
    writeScanView({ view: 'marked', filter: 'all', scrollTop: 0, lastScanUtcMs: FIXTURE_FINDINGS.lastScanUtcMs });
    requestScanIntent('new');
    serve(ok({ ...FIXTURE_FINDINGS, items: FIXTURE_FINDINGS.items.map((i, n) => (n === 2 ? { ...i, isNew: true } : i)) }));
    renderTab();
    await waitFor(() => expect(screen.getByRole('radio', { name: /wingman\.scan\.filter\.new/ })).toBeChecked());
  });

  it('falls back to the usual chip when Home asked for New and nothing is new any more', async () => {
    requestScanIntent('new');
    serve(ok({ ...FIXTURE_FINDINGS, items: FIXTURE_FINDINGS.items.map(i => ({ ...i, isNew: false })) }));
    renderTab();
    await ready();
    expect(screen.queryByRole('radio', { name: /wingman\.scan\.filter\.new/ })).toBeNull();
    expect(screen.getByRole('radio', { name: /wingman\.scan\.filter\.attention/ })).toBeChecked();
  });

  it('tells the service only about the unseen rows in the list on screen, and the rest when their chip opens', async () => {
    writeScanView({ view: 'findings', filter: 'cleanup', scrollTop: 0, lastScanUtcMs: FIXTURE_FINDINGS.lastScanUtcMs });
    serve(ok(withUnseen(HIK, RTK)));
    renderTab();
    await ready();
    await waitFor(() => expect(api.markScanSeen).toHaveBeenCalledTimes(1));
    // Clean up lists the recommended items; the other unseen one is not on screen yet.
    expect(api.markScanSeen).toHaveBeenCalledWith([HIK]);
    fireEvent.click(screen.getByRole('radio', { name: /wingman\.scan\.filter\.attention/ }));
    await waitFor(() => expect(api.markScanSeen).toHaveBeenCalledTimes(2));
    expect(api.markScanSeen).toHaveBeenLastCalledWith([RTK]);
  });

  it('tags the rows that were unseen when the tab opened, and leaves the others alone', async () => {
    serve(ok(withUnseen(RTK)));
    renderTab();
    await ready();
    expect(within(row('RtkAudUService')).getByText('wingman.scan.tag.new')).toBeInTheDocument();
    expect(within(row('HikCentral Lite')).queryByText('wingman.scan.tag.new')).toBeNull();
    // Showing it cleared the unseen flag, and the row keeps its tag for the visit.
    await waitFor(() => expect(api.markScanSeen).toHaveBeenCalledTimes(1));
    expect(within(row('RtkAudUService')).getByText('wingman.scan.tag.new')).toBeInTheDocument();
  });

  it('posts nothing when nothing is unseen', async () => {
    serve(ok(withUnseen()));
    renderTab();
    await ready();
    expect(api.markScanSeen).not.toHaveBeenCalled();
  });

  it('reads again when the window becomes visible and posts from the fresh copy, never the stale one', async () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    try {
      serve(ok(withUnseen(HIK, RTK)));
      renderTab();
      await ready();
      expect(api.markScanSeen).not.toHaveBeenCalled();
      const before = api.fetchScanFindings.mock.calls.length;
      // While hidden the Hik item went away: only Rtk is still unseen.
      serve(ok(withUnseen(RTK)));
      visibility.mockReturnValue('visible');
      act(() => { document.dispatchEvent(new Event('visibilitychange')); });
      await waitFor(() => expect(api.markScanSeen).toHaveBeenCalledTimes(1));
      expect(api.fetchScanFindings.mock.calls.length).toBeGreaterThan(before);
      expect(api.markScanSeen).toHaveBeenCalledWith([RTK]);
    } finally {
      visibility.mockRestore();
    }
  });

  it('never calls the seen route on an older service that sends no unseen flag', async () => {
    serve(ok({ ...FIXTURE_FINDINGS, items: FIXTURE_FINDINGS.items.map(i => ({ ...i, unseen: undefined })) }));
    renderTab();
    await ready();
    expect(api.markScanSeen).not.toHaveBeenCalled();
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

  it('still drops a waiting row when each read takes longer than the poll interval', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderTab();
      const hik = within(await screen.findByRole('listitem', { name: 'HikCentral Lite' }));
      fireEvent.click(hik.getByRole('button', { name: 'wingman.scan.action.uninstall' }));
      fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'wingman.scan.action.uninstall' }));
      await waitFor(() => expect(api.uninstallScanItem).toHaveBeenCalledTimes(1));
      const gone = { kind: 'ok', data: { ...FIXTURE_FINDINGS, items: FIXTURE_FINDINGS.items.map(i => (i.name === 'HikCentral Lite' ? { ...i, status: 'gone' as const } : i)) } };
      api.fetchScanFindings.mockClear();
      api.fetchScanFindings.mockImplementation(() => new Promise(resolve => { setTimeout(() => resolve(gone), 7000); }));
      await vi.advanceTimersByTimeAsync(20_000);
      await waitFor(() => expect(screen.queryByRole('listitem', { name: 'HikCentral Lite' })).toBeNull());
      // Ticks shared the read under way instead of starting a new one each time.
      expect(api.fetchScanFindings.mock.calls.length).toBeLessThanOrEqual(3);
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
      // Jump the clock instead of ticking through every poll: one poll after the jump re-checks the wait.
      const t0 = Date.now();
      vi.setSystemTime(t0 + 14 * 60_000);
      await act(async () => { await vi.advanceTimersByTimeAsync(5500); });
      expect(row('HikCentral Lite').textContent).toContain('wingman.scan.uninstall.waiting');
      vi.setSystemTime(t0 + 16 * 60_000);
      await act(async () => { await vi.advanceTimersByTimeAsync(5500); });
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
    // Let the write finish and its follow-up read land inside the test, so no work outlives it.
    const reads = api.fetchScanFindings.mock.calls.length;
    await act(async () => { release(true); });
    await waitFor(() => expect(api.fetchScanFindings.mock.calls.length).toBeGreaterThan(reads));
    await waitFor(() => expect(menuItem('HikCentral Lite', 'wingman.scan.action.known')).toBeEnabled());
  });

  it('shows one toast for a failed write even when the follow-up read fails too', async () => {
    api.putScanMark.mockResolvedValue(false);
    renderTab();
    await screen.findByRole('listitem', { name: 'HikCentral Lite' });
    api.fetchScanFindings.mockResolvedValue({ kind: 'failed' });
    fireEvent.click(menuItem('HikCentral Lite', 'wingman.scan.action.known'));
    await waitFor(() => expect(toast.push).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(menuItem('HikCentral Lite', 'wingman.scan.action.known')).toBeEnabled());
    expect(toast.push).toHaveBeenCalledTimes(1);
    expect(toast.push).toHaveBeenCalledWith({ title: 'wingman.scan.actionFailed' });
  });
});
