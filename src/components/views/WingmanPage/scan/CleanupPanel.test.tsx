import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FIXTURE_ITEMS, SCAN_NOW } from './scanFixtures';
import { CleanupJobView, CleanupPanel } from './CleanupPanel';
import { forgetCleanupJob, LOST_AFTER_MS, useCleanupRun } from './useCleanupRun';

vi.mock('../../../../lib/i18n', () => ({
  useTranslation: () => ({
    language: 'en-US',
    t: (key: string, params?: Record<string, string | number>) => (params && Object.keys(params).length > 0 ? `${key} ${JSON.stringify(params)}` : key),
  }),
}));

const api = vi.hoisted(() => ({ startCleanup: vi.fn(), fetchCleanupJob: vi.fn() }));
vi.mock('../../../../api/wingmanScan', () => api);

// Mirrors the Scan tab: one run feeds both the selection panel and the job view.
function Harness({ onDone, onSkip, firstScan = true, activeJobId, items = FIXTURE_ITEMS, second = false, scanBusy = false }: { onDone: () => void; onSkip: () => void; firstScan?: boolean; activeJobId?: string; items?: typeof FIXTURE_ITEMS; second?: boolean; scanBusy?: boolean }) {
  const run = useCleanupRun(activeJobId);
  const names = new Map(items.map(i => [i.key, i.name]));
  const shown = run.job !== null || run.lost;
  return (
    <>
      {shown
        ? <CleanupJobView run={run} names={names} onClose={() => { run.clear(); onDone(); }} />
        : <CleanupPanel items={items} run={run} firstScan={firstScan} nowMs={SCAN_NOW} scanBusy={scanBusy} onKeep={vi.fn()} onSkip={onSkip} />}
      {second && !shown && <CleanupPanel items={items} run={run} firstScan={false} nowMs={SCAN_NOW} onKeep={vi.fn()} onSkip={onSkip} />}
    </>
  );
}

const renderPanel = (over: Partial<React.ComponentProps<typeof Harness>> = {}) => {
  const onDone = vi.fn();
  const onSkip = vi.fn();
  const view = render(<Harness onDone={onDone} onSkip={onSkip} {...over} />);
  return { onDone, onSkip, view };
};
const row = (name: string) => screen.getByRole('listitem', { name });
const box = (name: string) => within(row(name)).getByRole('checkbox');

beforeEach(() => {
  forgetCleanupJob();
  api.startCleanup.mockReset();
  api.fetchCleanupJob.mockReset();
});
afterEach(() => vi.useRealTimers());

describe('CleanupPanel first-scan report', () => {
  it('offers nothing to run when nothing is worth cleaning', () => {
    renderPanel({ items: FIXTURE_ITEMS.filter(i => i.name === 'Nexus') });
    expect(screen.getByRole('button', { name: 'wingman.scan.cleanup.button {"count":0}' })).toBeDisabled();
  });

  it('pre-checks only the recommended items and groups bloat first', () => {
    renderPanel();
    expect(box('HikCentral Lite')).toBeChecked();
    expect(box('SoftLandingRefreshForExpirationTask')).toBeChecked();
    expect(box('NZXT CAM')).toBeChecked();
    expect(box('RtkAudUService')).not.toBeChecked();
    expect(box('RustDesk')).not.toBeChecked();
    const groups = screen.getAllByRole('region').map(r => r.getAttribute('aria-label'));
    expect(groups[0]).toBe('wingman.scan.category.bloat');
  });

  it('shows the reasons as short lines and keeps an item a game needs out of the list', () => {
    renderPanel();
    expect(within(row('HikCentral Lite')).getByText('wingman.scan.reason.unused {"when":"4 months ago"}')).toBeInTheDocument();
    expect(within(row('NZXT CAM')).getByText('wingman.scan.reason.nexusReplaces {"vendor":"NZXT"}')).toBeInTheDocument();
    expect(screen.queryByRole('listitem', { name: 'Razer Game Manager Service 3' })).toBeNull();
  });

  it('counts the selection on the button as the user ticks and unticks', () => {
    renderPanel();
    expect(screen.getByRole('button', { name: 'wingman.scan.cleanup.button {"count":3}' })).toBeInTheDocument();
    fireEvent.click(box('RustDesk'));
    fireEvent.click(box('NZXT CAM'));
    expect(screen.getByRole('button', { name: 'wingman.scan.cleanup.button {"count":3}' })).toBeInTheDocument();
    fireEvent.click(box('HikCentral Lite'));
    expect(screen.getByRole('button', { name: 'wingman.scan.cleanup.button {"count":2}' })).toBeInTheDocument();
  });

  it('lets the user skip the report', () => {
    const { onSkip } = renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'wingman.scan.first.skip' }));
    expect(onSkip).toHaveBeenCalledTimes(1);
  });
});

describe('CleanupPanel confirm and run', () => {
  it('lists exactly what will happen, mentions the restore point, and has Cancel on the left', async () => {
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'wingman.scan.cleanup.button {"count":3}' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('wingman.scan.cleanup.confirm.line {"action":"wingman.scan.cleanup.action.uninstall","name":"HikCentral Lite"}')).toBeInTheDocument();
    expect(within(dialog).getByText('wingman.scan.cleanup.confirm.line {"action":"wingman.scan.cleanup.action.disable-startup","name":"Windows tips and promotion refresh task"}')).toBeInTheDocument();
    expect(within(dialog).getByText('wingman.scan.cleanup.confirm.line {"action":"wingman.scan.cleanup.action.stop","name":"NZXT CAM"}')).toBeInTheDocument();
    expect(within(dialog).getByText('wingman.undo.restore')).toBeInTheDocument();
    expect(within(dialog).getAllByRole('button')[0]).toHaveTextContent('confirm.cancel');
    fireEvent.click(within(dialog).getAllByRole('button')[0]);
    expect(api.startCleanup).not.toHaveBeenCalled();
  });

  it('sends the chosen actions only, then follows each item to a measured result', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.startCleanup.mockResolvedValue({ jobId: 'job1' });
    const hik = (status: string, extra = {}) => ({ key: 'hikvision|hikcentral lite', action: 'uninstall', status, ...extra });
    api.fetchCleanupJob
      .mockResolvedValueOnce({ actions: [hik('needs-user'), { key: 'microsoft|softlanding refresh task', action: 'disable-startup', status: 'queued' }] })
      .mockResolvedValue({ actions: [hik('done', { freedMemMb: 917, freedDiskMb: 14_336 }), { key: 'microsoft|softlanding refresh task', action: 'disable-startup', status: 'failed', message: 'Access denied' }] });
    const { onDone } = renderPanel();
    fireEvent.click(box('NZXT CAM'));
    fireEvent.click(screen.getByRole('button', { name: 'wingman.scan.cleanup.button {"count":2}' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'wingman.scan.cleanup.confirm.ok' }));
    await waitFor(() => expect(api.startCleanup).toHaveBeenCalledWith([
      { key: 'hikvision|hikcentral lite', action: 'uninstall' },
      { key: 'microsoft|softlanding refresh task', action: 'disable-startup' },
    ], false));
    expect(await screen.findByText('wingman.scan.cleanup.needsUser')).toBeInTheDocument();
    await vi.advanceTimersByTimeAsync(1600);
    expect(await screen.findByText('wingman.scan.cleanup.result.partial {"done":1,"failed":1}')).toBeInTheDocument();
    expect(screen.getByText('wingman.scan.cleanup.result.failedNext')).toBeInTheDocument();
    expect(within(row('HikCentral Lite')).getByText('wingman.scan.cleanup.did.uninstall')).toBeInTheDocument();
    expect(within(row('HikCentral Lite')).queryByText('wingman.scan.cleanup.action.uninstall')).toBeNull();
    expect(screen.getByText('wingman.scan.code.generic')).toBeInTheDocument();
    expect(screen.queryByText('Access denied')).toBeNull();
    expect(screen.getByText('wingman.scan.cleanup.status.failed')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'wingman.scan.cleanup.close' }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('says plainly that everything finished, without inventing amounts', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.startCleanup.mockResolvedValue({ jobId: 'job1' });
    api.fetchCleanupJob.mockResolvedValue({ actions: [{ key: 'hikvision|hikcentral lite', action: 'uninstall', status: 'done' }] });
    renderPanel();
    fireEvent.click(box('NZXT CAM'));
    fireEvent.click(box('SoftLandingRefreshForExpirationTask'));
    fireEvent.click(screen.getByRole('button', { name: 'wingman.scan.cleanup.button {"count":1}' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'wingman.scan.cleanup.confirm.ok' }));
    expect(await screen.findByText('wingman.scan.cleanup.result.allDone.one {"count":1}')).toBeInTheDocument();
    expect(screen.queryByText(/MB|GB/)).toBeNull();
  });

  it('reports a batch the service refused and returns to the list', async () => {
    api.startCleanup.mockResolvedValue({ jobId: null });
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'wingman.scan.cleanup.button {"count":3}' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'wingman.scan.cleanup.confirm.ok' }));
    expect(await screen.findByText('wingman.scan.cleanup.startFailed')).toBeInTheDocument();
    expect(box('HikCentral Lite')).toBeInTheDocument();
  });
});

describe('CleanupPanel confirm wording', () => {
  it('mentions the restore point only when the batch uninstalls or removes something', async () => {
    renderPanel();
    fireEvent.click(box('HikCentral Lite'));
    fireEvent.click(screen.getByRole('button', { name: 'wingman.scan.cleanup.button {"count":2}' }));
    expect(within(await screen.findByRole('alertdialog')).queryByText('wingman.undo.restore')).toBeNull();
  });
});

describe('confirm wording by action', () => {
  it('says nothing is uninstalled when the batch only turns off startup, and titles an all-removal batch as a removal', async () => {
    renderPanel();
    fireEvent.click(box('HikCentral Lite'));
    fireEvent.click(box('NZXT CAM'));
    fireEvent.click(screen.getByRole('button', { name: 'wingman.scan.cleanup.button {"count":1}' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('wingman.undo.startup')).toBeInTheDocument();
    fireEvent.click(within(dialog).getAllByRole('button')[0]);
  });

  it('uses the removal title when every pick is a removal', async () => {
    renderPanel();
    fireEvent.click(box('SoftLandingRefreshForExpirationTask'));
    fireEvent.click(box('NZXT CAM'));
    fireEvent.click(screen.getByRole('button', { name: 'wingman.scan.cleanup.button {"count":1}' }));
    expect(await screen.findByText(/wingman\.scan\.cleanup\.confirm\.titleRemove/)).toBeInTheDocument();
  });
});

describe('one clean-up job at a time', () => {
  it('refuses a second batch while one runs and shows its progress instead of a new confirm', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.startCleanup.mockResolvedValue({ jobId: 'job1' });
    api.fetchCleanupJob.mockResolvedValue({ jobId: 'job1', state: 'running', actions: [{ key: 'hikvision|hikcentral lite', action: 'uninstall', status: 'running' }] });
    renderPanel({ second: true });
    fireEvent.click(screen.getAllByRole('button', { name: /wingman\.scan\.cleanup\.button/ })[0]);
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'wingman.scan.cleanup.confirm.ok' }));
    expect(await screen.findByText('wingman.scan.cleanup.running')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /wingman\.scan\.cleanup\.button/ })).toBeNull();
    expect(api.startCleanup).toHaveBeenCalledTimes(1);
  });
});

describe('a job outlives its panel', () => {
  it('picks the job up again after a remount, from the page session or from the service', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.startCleanup.mockResolvedValue({ jobId: 'job1' });
    api.fetchCleanupJob.mockResolvedValue({ jobId: 'job1', state: 'running', actions: [{ key: 'hikvision|hikcentral lite', action: 'uninstall', status: 'running' }] });
    const first = renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'wingman.scan.cleanup.button {"count":3}' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'wingman.scan.cleanup.confirm.ok' }));
    await screen.findByText('wingman.scan.cleanup.running');
    first.view.unmount();
    renderPanel();
    expect(await screen.findByText('wingman.scan.cleanup.running')).toBeInTheDocument();
    expect(api.fetchCleanupJob).toHaveBeenLastCalledWith('job1');
  });

  it('adopts the job the service reports as active', async () => {
    api.fetchCleanupJob.mockResolvedValue({ jobId: 'other', state: 'running', actions: [{ key: 'nzxt|nzxt cam', action: 'stop', status: 'running' }] });
    renderPanel({ activeJobId: 'other' });
    expect(await screen.findByText('wingman.scan.cleanup.running')).toBeInTheDocument();
    expect(api.fetchCleanupJob).toHaveBeenCalledWith('other');
    expect(screen.queryByRole('button', { name: /wingman\.scan\.cleanup\.button/ })).toBeNull();
  });

  it('gives up on a job the service stops answering for, backs off, and offers Close', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.fetchCleanupJob.mockResolvedValue(null);
    const { onDone } = renderPanel({ activeJobId: 'gone' });
    await vi.advanceTimersByTimeAsync(5000);
    const early = api.fetchCleanupJob.mock.calls.length;
    expect(early).toBeLessThan(5);
    await vi.advanceTimersByTimeAsync(LOST_AFTER_MS + 20_000);
    expect(await screen.findByText('wingman.scan.cleanup.lost')).toBeInTheDocument();
    const calls = api.fetchCleanupJob.mock.calls.length;
    expect(calls).toBeLessThan(25);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(api.fetchCleanupJob.mock.calls.length).toBe(calls);
    fireEvent.click(screen.getByRole('button', { name: 'wingman.scan.cleanup.close' }));
    expect(onDone).toHaveBeenCalled();
  });
});

describe('restore point', () => {
  const blocked = {
    jobId: 'job1', state: 'done', restorePoint: { created: false, note: 'Windows said no' },
    actions: [
      { key: 'hikvision|hikcentral lite', action: 'uninstall', status: 'needs-user', code: 'restore-point-failed', message: 'Windows could not create a restore point first.' },
      { key: 'microsoft|softlanding refresh task', action: 'disable-startup', status: 'done' },
    ],
  };

  it('says Windows could not make a restore point, offers to continue, and resubmits only the blocked removals', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.startCleanup.mockResolvedValue({ jobId: 'job1' });
    api.fetchCleanupJob.mockResolvedValue(blocked);
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'wingman.scan.cleanup.button {"count":3}' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'wingman.scan.cleanup.confirm.ok' }));
    expect(await screen.findByText('wingman.scan.cleanup.restoreFailed.message')).toBeInTheDocument();
    expect(screen.queryByText('Windows said no')).toBeNull();
    expect(screen.queryByText('wingman.scan.cleanup.needsUser')).toBeNull();
    expect(screen.getByText('wingman.scan.cleanup.result.needsUser {"count":1}')).toBeInTheDocument();
    api.startCleanup.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'wingman.scan.cleanup.restoreFailed.continue' }));
    await waitFor(() => expect(api.startCleanup).toHaveBeenCalledWith([{ key: 'hikvision|hikcentral lite', action: 'uninstall' }], true));
  });

  it('keeps the finished job on screen when the Continue is refused, so Close and a new selection work again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.startCleanup.mockResolvedValueOnce({ jobId: 'job1' });
    api.fetchCleanupJob.mockResolvedValue(blocked);
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'wingman.scan.cleanup.button {"count":3}' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'wingman.scan.cleanup.confirm.ok' }));
    const cont = await screen.findByRole('button', { name: 'wingman.scan.cleanup.restoreFailed.continue' });
    api.startCleanup.mockResolvedValueOnce({ jobId: null, code: 'cleanup-running' });
    fireEvent.click(cont);
    expect(await screen.findByText('wingman.scan.code.cleanup-running')).toBeInTheDocument();
    expect(screen.getByText('wingman.scan.cleanup.restoreFailed.message')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'wingman.scan.cleanup.restoreFailed.continue' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'wingman.scan.cleanup.close' }));
    expect(await screen.findByRole('button', { name: /wingman\.scan\.cleanup\.button/ })).toBeEnabled();
  });
});

describe('a closed job stays closed', () => {
  it('does not bring a closed job back when the findings still name it', async () => {
    api.fetchCleanupJob.mockResolvedValue({ jobId: 'old', state: 'done', actions: [{ key: 'hikvision|hikcentral lite', action: 'uninstall', status: 'done' }] });
    const onDone = vi.fn();
    const onSkip = vi.fn();
    const view = render(<Harness onDone={onDone} onSkip={onSkip} activeJobId="old" />);
    fireEvent.click(await screen.findByRole('button', { name: 'wingman.scan.cleanup.close' }));
    view.rerender(<Harness onDone={onDone} onSkip={onSkip} activeJobId="old" />);
    expect(await screen.findByRole('button', { name: /wingman\.scan\.cleanup\.button/ })).toBeInTheDocument();
    expect(screen.queryByText(/wingman\.scan\.cleanup\.result\.allDone/)).toBeNull();
    api.fetchCleanupJob.mockResolvedValue({ jobId: 'newer', state: 'running', actions: [{ key: 'nzxt|nzxt cam', action: 'stop', status: 'running' }] });
    view.rerender(<Harness onDone={onDone} onSkip={onSkip} activeJobId="newer" />);
    expect(await screen.findByText('wingman.scan.cleanup.running')).toBeInTheDocument();
  });
});

describe('CleanupPanel guards', () => {
  it('disables Keep and the clean-up button while a scan runs', () => {
    renderPanel({ scanBusy: true });
    expect(screen.getByRole('button', { name: /wingman\.scan\.cleanup\.button/ })).toBeDisabled();
    for (const keep of screen.getAllByRole('button', { name: 'wingman.scan.action.known' })) expect(keep).toBeDisabled();
  });

  it('unticks a kept item, so it is not sent if it reappears from a stale read', async () => {
    api.startCleanup.mockResolvedValue({ jobId: 'j1' });
    api.fetchCleanupJob.mockResolvedValue({ jobId: 'j1', state: 'running', actions: [] });
    const { view } = renderPanel({ firstScan: false });
    fireEvent.click(within(row('HikCentral Lite')).getByRole('button', { name: 'wingman.scan.action.known' }));
    expect(box('HikCentral Lite')).not.toBeChecked();
    view.rerender(<Harness onDone={vi.fn()} onSkip={vi.fn()} firstScan={false} items={[...FIXTURE_ITEMS]} />);
    fireEvent.click(screen.getByRole('button', { name: /wingman\.scan\.cleanup\.button/ }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'wingman.scan.cleanup.confirm.ok' }));
    await waitFor(() => expect(api.startCleanup).toHaveBeenCalled());
    expect((api.startCleanup.mock.calls[0][0] as { key: string }[]).map(a => a.key)).not.toContain('hikvision|hikcentral lite');
  });

  it('never sends an item that is marked in the current findings, whatever the selection says', async () => {
    api.startCleanup.mockResolvedValue({ jobId: 'j1' });
    api.fetchCleanupJob.mockResolvedValue({ jobId: 'j1', state: 'running', actions: [] });
    const marked = FIXTURE_ITEMS.map(i => (i.name === 'HikCentral Lite' ? { ...i, mark: { mark: 'known' as const, markedUtcMs: 1 } } : i));
    renderPanel({ firstScan: false, items: marked });
    fireEvent.click(screen.getByRole('button', { name: /wingman\.scan\.cleanup\.button/ }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'wingman.scan.cleanup.confirm.ok' }));
    await waitFor(() => expect(api.startCleanup).toHaveBeenCalled());
    expect((api.startCleanup.mock.calls[0][0] as { key: string }[]).map(a => a.key)).not.toContain('hikvision|hikcentral lite');
  });

  it('hides the failed summary lines when the caller already states them', () => {
    api.fetchCleanupJob.mockResolvedValue(null);
    const run = { job: { jobId: 'j', state: 'done' as const, actions: [{ key: 'a', action: 'uninstall' as const, status: 'done' as const }, { key: 'b', action: 'uninstall' as const, status: 'failed' as const }] }, active: false, starting: false, startFailed: false, lost: false, start: vi.fn(), clear: vi.fn() };
    const view = render(<CleanupJobView run={run} names={new Map()} onClose={vi.fn()} />);
    expect(screen.getByText('wingman.scan.cleanup.result.failedNext')).toBeInTheDocument();
    view.unmount();
    render(<CleanupJobView run={run} names={new Map()} onClose={vi.fn()} hideSummary />);
    expect(screen.queryByText('wingman.scan.cleanup.result.failedNext')).toBeNull();
  });
});
