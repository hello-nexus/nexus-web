import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FIXTURE_ITEMS, SCAN_NOW } from './scanFixtures';
import { CleanupPanel } from './CleanupPanel';

vi.mock('../../../../lib/i18n', () => ({
  useTranslation: () => ({
    language: 'en-US',
    t: (key: string, params?: Record<string, string | number>) => (params && Object.keys(params).length > 0 ? `${key} ${JSON.stringify(params)}` : key),
  }),
}));

const api = vi.hoisted(() => ({ startCleanup: vi.fn(), fetchCleanupJob: vi.fn() }));
vi.mock('../../../../api/wingmanScan', () => api);

const renderPanel = (over: Partial<React.ComponentProps<typeof CleanupPanel>> = {}) => {
  const onDone = vi.fn();
  const onSkip = vi.fn();
  render(<CleanupPanel items={FIXTURE_ITEMS} firstScan nowMs={SCAN_NOW} onDone={onDone} onSkip={onSkip} {...over} />);
  return { onDone, onSkip };
};
const row = (name: string) => screen.getByRole('listitem', { name });
const box = (name: string) => within(row(name)).getByRole('checkbox');

beforeEach(() => {
  api.startCleanup.mockReset();
  api.fetchCleanupJob.mockReset();
});
afterEach(() => vi.useRealTimers());

describe('CleanupPanel first-scan report', () => {
  it('leads with the recommended count and an estimate from current usage', () => {
    renderPanel();
    expect(screen.getByText('wingman.scan.first.headline {"count":3}')).toBeInTheDocument();
    expect(screen.getByText('wingman.scan.first.estimate {"mem":"922 MB","disk":"14 GB","startup":2}')).toBeInTheDocument();
  });

  it('says so when nothing is worth cleaning', () => {
    renderPanel({ items: FIXTURE_ITEMS.filter(i => i.name === 'Nexus') });
    expect(screen.getByText('wingman.scan.first.nothing')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /wingman\.scan\.cleanup\.button/ })).toBeDisabled();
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
    expect(within(dialog).getByText('wingman.scan.cleanup.confirm.line {"action":"wingman.scan.cleanup.action.disable-startup","name":"SoftLandingRefreshForExpirationTask"}')).toBeInTheDocument();
    expect(within(dialog).getByText('wingman.scan.cleanup.confirm.line {"action":"wingman.scan.cleanup.action.stop","name":"NZXT CAM"}')).toBeInTheDocument();
    expect(within(dialog).getByText('wingman.scan.cleanup.confirm.restore')).toBeInTheDocument();
    expect(within(dialog).getAllByRole('button')[0]).toHaveTextContent('confirm.cancel');
    fireEvent.click(within(dialog).getAllByRole('button')[0]);
    expect(api.startCleanup).not.toHaveBeenCalled();
  });

  it('sends the chosen actions only, then follows each item to a measured result', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.startCleanup.mockResolvedValue('job1');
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
    ]));
    expect(await screen.findByText('wingman.scan.cleanup.needsUser')).toBeInTheDocument();
    await vi.advanceTimersByTimeAsync(1600);
    expect(await screen.findByText('wingman.scan.cleanup.result.title')).toBeInTheDocument();
    expect(screen.getByText('wingman.scan.cleanup.result.summary {"done":1,"failed":1}')).toBeInTheDocument();
    expect(screen.getByText('Access denied')).toBeInTheDocument();
    expect(screen.getByText(/wingman\.scan\.cleanup\.result\.freedMem \{"mem":"917 MB"\}.*wingman\.scan\.cleanup\.result\.freedDisk \{"disk":"14 GB"\}/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'wingman.scan.cleanup.close' }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('claims nothing freed when the service measured nothing', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.startCleanup.mockResolvedValue('job1');
    api.fetchCleanupJob.mockResolvedValue({ actions: [{ key: 'hikvision|hikcentral lite', action: 'uninstall', status: 'done' }] });
    renderPanel();
    fireEvent.click(box('NZXT CAM'));
    fireEvent.click(box('SoftLandingRefreshForExpirationTask'));
    fireEvent.click(screen.getByRole('button', { name: 'wingman.scan.cleanup.button {"count":1}' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'wingman.scan.cleanup.confirm.ok' }));
    expect(await screen.findByText('wingman.scan.cleanup.result.none')).toBeInTheDocument();
  });

  it('reports a batch the service refused and returns to the list', async () => {
    api.startCleanup.mockResolvedValue(null);
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'wingman.scan.cleanup.button {"count":3}' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'wingman.scan.cleanup.confirm.ok' }));
    expect(await screen.findByText('wingman.scan.cleanup.startFailed')).toBeInTheDocument();
    expect(box('HikCentral Lite')).toBeInTheDocument();
  });
});
