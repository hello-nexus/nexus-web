import type { ReactElement } from 'react';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FirmwareStatusItem } from './useFirmwareStatus';
import type { FlashStatus } from './useFlashStatus';

// fetchRecoveryRows is mocked: the cadence and stop-on-unmount are the layer under test.

const fetchMock = vi.fn();
vi.mock('../api/firmwareRecovery', () => ({
  fetchRecoveryRows: () => fetchMock(),
  recoverFirmware: vi.fn(),
  recoverFirmwareAgain: vi.fn(),
}));

const pushMock = vi.fn();
vi.mock('../components/common/Toast/Toast', () => ({ useToastSafe: () => ({ push: pushMock }) }));

import { recoverFirmware, recoverFirmwareAgain } from '../api/firmwareRecovery';
import { useRecoverConfirm, useRecoveryRow } from './useFirmwareRecovery';

const ROW = {
  deviceType: 'qseries', firmwareType: 'q60', name: 'HYTE Q60', category: 'cooling',
  currentVersion: '', availableVersion: '1.2.3', updateAvailable: false, availableVersions: [], devImages: [],
  needsRecovery: true, recoveryState: 'ready',
} as FirmwareStatusItem;

describe('useRecoveryRow', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock.mockReset();
  });
  afterEach(() => vi.useRealTimers());

  it('fetches on mount, then every 10 s, and stops when unmounted', async () => {
    fetchMock.mockResolvedValue([ROW]);
    const { result, unmount } = renderHook(() => useRecoveryRow(true));
    await act(async () => { await Promise.resolve(); });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current.item?.name).toBe('HYTE Q60');

    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('clears the item once the service reports no recovery rows', async () => {
    fetchMock.mockResolvedValueOnce([ROW]).mockResolvedValue([]);
    const { result } = renderHook(() => useRecoveryRow(true));
    await act(async () => { await Promise.resolve(); });
    expect(result.current.item).not.toBeNull();

    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(result.current.item).toBeNull();
  });

  it('keeps the last row when a poll fails', async () => {
    fetchMock.mockResolvedValueOnce([ROW]).mockResolvedValue(null);
    const { result } = renderHook(() => useRecoveryRow(true));
    await act(async () => { await Promise.resolve(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(result.current.item).not.toBeNull();
  });

  it('does not poll while disabled', async () => {
    renderHook(() => useRecoveryRow(false));
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('useRecoverConfirm', () => {
  const flash = (over: Partial<FlashStatus>): FlashStatus => ({
    active: false, deviceType: 'q60', version: '1.2.3', phase: 'idle', percent: 0, message: '', success: false, error: '', ...over,
  });

  async function startRecovery(initial: FlashStatus) {
    vi.mocked(recoverFirmware).mockResolvedValue({ started: true } as Awaited<ReturnType<typeof recoverFirmware>>);
    const hook = renderHook(({ st }) => useRecoverConfirm(() => {}, st), { initialProps: { st: initial } });
    act(() => hook.result.current.request(ROW));
    await act(async () => {
      (hook.result.current.modal as ReactElement<{ onConfirm: () => void }>).props.onConfirm();
      await Promise.resolve();
    });
    return hook;
  }

  beforeEach(() => pushMock.mockReset());

  it('toasts restored once the started recovery finishes, ignoring a stale earlier "done"', async () => {
    const { rerender } = await startRecovery(flash({ phase: 'done', success: true }));
    expect(pushMock).not.toHaveBeenCalled();

    rerender({ st: flash({ active: true, phase: 'downloading' }) });
    rerender({ st: flash({ phase: 'done', success: true }) });
    expect(pushMock).toHaveBeenCalledTimes(1);
    expect(pushMock.mock.calls[0][0].title).toMatch(/devices\.firmware\.recovery\.restored/);
  });

  it('does not toast a failed recovery', async () => {
    const { rerender } = await startRecovery(flash({}));
    rerender({ st: flash({ active: true, phase: 'downloading' }) });
    rerender({ st: flash({ phase: 'failed', error: 'x' }) });
    expect(pushMock).not.toHaveBeenCalled();
  });
});

describe('useRecoverConfirm, choose device', () => {
  const CANDIDATES = [
    { firmwareType: 'np50', name: 'HYTE NP50', version: '2.0.5.1' },
    { firmwareType: 'smarthub', name: 'HYTE SmartHub', version: '1.0.2' },
  ];
  const CHOOSE_ROW = { ...ROW, firmwareType: '', availableVersion: '', recoveryState: 'choose', recoveryCandidates: CANDIDATES } as FirmwareStatusItem;
  const AGAIN_ROW = { ...ROW, needsRecovery: false, recoveryState: '', recoverAgain: [CANDIDATES[1]] } as FirmwareStatusItem;

  function mountModal(item: FirmwareStatusItem, again: boolean) {
    const onStarted = vi.fn();
    function Harness() {
      const { requestChoose, modal } = useRecoverConfirm(onStarted, null);
      return <><button type="button" onClick={() => requestChoose(item, again)}>open</button>{modal}</>;
    }
    render(<Harness />);
    fireEvent.click(screen.getByText('open'));
    return { onStarted };
  }

  async function tickAndRecover() {
    fireEvent.click(screen.getByRole('checkbox'));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'devices.firmware.recovery.action' }));
      await Promise.resolve();
    });
  }

  beforeEach(() => {
    vi.mocked(recoverFirmware).mockReset();
    vi.mocked(recoverFirmwareAgain).mockReset();
  });

  it('posts the preselected candidate to recover', async () => {
    vi.mocked(recoverFirmware).mockResolvedValue({ started: true });
    const { onStarted } = mountModal(CHOOSE_ROW, false);
    await tickAndRecover();
    expect(recoverFirmware).toHaveBeenCalledWith('np50', '2.0.5.1');
    expect(recoverFirmwareAgain).not.toHaveBeenCalled();
    expect(onStarted).toHaveBeenCalled();
  });

  it('posts recover-again candidates to the recover-again endpoint', async () => {
    vi.mocked(recoverFirmwareAgain).mockResolvedValue({ started: true });
    mountModal(AGAIN_ROW, true);
    await tickAndRecover();
    expect(recoverFirmwareAgain).toHaveBeenCalledWith('smarthub', '1.0.2');
    expect(recoverFirmware).not.toHaveBeenCalled();
  });

  it('keeps the dialog open and shows the refusal message', async () => {
    vi.mocked(recoverFirmwareAgain).mockResolvedValue({ started: false, error: true, msg: 'Another flash is running', reason: 'busy' });
    const { onStarted } = mountModal(AGAIN_ROW, true);
    await tickAndRecover();
    expect(screen.getByText('devices.firmware.recovery.reason.busy')).toBeTruthy();
    expect(screen.queryByText('Another flash is running')).toBeNull();
    expect(onStarted).not.toHaveBeenCalled();
  });

  it('shows the generic message for an unknown reason', async () => {
    vi.mocked(recoverFirmware).mockResolvedValue({ started: false, error: true, msg: 'x', reason: 'brandNew' });
    mountModal(CHOOSE_ROW, false);
    await tickAndRecover();
    expect(screen.getByText('devices.firmware.recovery.startFailed')).toBeTruthy();
  });

  it('keeps Cancel disabled and the dialog open while the post is in flight', async () => {
    let resolve!: (v: { started: boolean }) => void;
    vi.mocked(recoverFirmware).mockReturnValue(new Promise(r => { resolve = r; }));
    mountModal(CHOOSE_ROW, false);
    fireEvent.click(screen.getByRole('checkbox'));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'devices.firmware.recovery.action' }));
      await Promise.resolve();
    });
    const cancel = screen.getByRole('button', { name: 'confirm.cancel' }) as HTMLButtonElement;
    expect(cancel.disabled).toBe(true);
    fireEvent.click(cancel);
    expect(screen.getByRole('checkbox')).toBeTruthy();
    await act(async () => { resolve({ started: true }); await Promise.resolve(); });
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('ignores Escape and a backdrop click while the post is in flight', async () => {
    let resolve!: (v: { started: boolean }) => void;
    vi.mocked(recoverFirmware).mockReturnValue(new Promise(r => { resolve = r; }));
    mountModal(CHOOSE_ROW, false);
    fireEvent.click(screen.getByRole('checkbox'));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'devices.firmware.recovery.action' }));
      await Promise.resolve();
    });
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(screen.getByRole('alertdialog'));
    expect(screen.getByRole('checkbox')).toBeTruthy();
    await act(async () => { resolve({ started: true }); await Promise.resolve(); });
  });

  it('opens nothing when the row has no candidates', () => {
    mountModal({ ...ROW, recoverAgain: [] } as FirmwareStatusItem, true);
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});

describe('useRecoverConfirm, started type', () => {
  it('records the started flash type and clears it once the recovery row is gone', async () => {
    vi.mocked(recoverFirmware).mockResolvedValue({ started: true });
    const hook = renderHook(({ row }) => useRecoverConfirm(() => {}, null, undefined, row), { initialProps: { row: ROW as FirmwareStatusItem | null } });
    expect(hook.result.current.startedType).toBeNull();
    act(() => hook.result.current.request(ROW));
    await act(async () => {
      (hook.result.current.modal as ReactElement<{ onConfirm: () => void }>).props.onConfirm();
      await Promise.resolve();
    });
    expect(hook.result.current.startedType).toBe('q60');
    hook.rerender({ row: null });
    expect(hook.result.current.startedType).toBeNull();
  });
});

describe('useRecoverConfirm, run end', () => {
  const AGAIN = { firmwareType: 'smarthub', name: 'HYTE SmartHub', version: '1.0.2' };
  const AGAIN_ROW = { ...ROW, deviceType: 'np50', needsRecovery: false, recoveryState: '', recoverAgain: [AGAIN] } as FirmwareStatusItem;
  const fl = (over: Partial<FlashStatus>): FlashStatus => ({
    active: false, deviceType: 'smarthub', version: '1.0.2', phase: 'idle', percent: 0, message: '', success: false, error: '', ...over,
  });

  async function startAgain(row: FirmwareStatusItem | null | undefined) {
    vi.mocked(recoverFirmwareAgain).mockResolvedValue({ started: true });
    const hook = renderHook(
      ({ st }) => useRecoverConfirm(() => {}, st, undefined, row),
      { initialProps: { st: null as FlashStatus | null } },
    );
    act(() => hook.result.current.requestChoose(AGAIN_ROW, true));
    await act(async () => {
      (hook.result.current.modal as ReactElement<{ onConfirm: (c: typeof AGAIN) => void }>).props.onConfirm(AGAIN);
      await Promise.resolve();
    });
    return hook;
  }

  it('pins a recover-again to its row, then drops the pin and started type when the flash ends', async () => {
    const hook = await startAgain(null);
    expect(hook.result.current.recoverAgainOrigin).toEqual({ rowKey: 'np50', deviceType: 'smarthub' });
    expect(hook.result.current.startedType).toBe('smarthub');

    hook.rerender({ st: fl({ active: true, phase: 'downloading' }) });
    expect(hook.result.current.recoverAgainOrigin).not.toBeNull();
    hook.rerender({ st: fl({ phase: 'done', success: true }) });
    expect(hook.result.current.recoverAgainOrigin).toBeNull();
    expect(hook.result.current.startedType).toBeNull();
  });

  it('drops both on a failed run even while a recovery row is shown', async () => {
    const hook = await startAgain(ROW);
    hook.rerender({ st: fl({ active: true, phase: 'downloading' }) });
    hook.rerender({ st: fl({ phase: 'failed', error: 'x' }) });
    expect(hook.result.current.recoverAgainOrigin).toBeNull();
    expect(hook.result.current.startedType).toBeNull();
  });

  it('keeps startedType after a success while the recovery row is still shown', async () => {
    const hook = await startAgain(ROW);
    hook.rerender({ st: fl({ active: true, phase: 'downloading' }) });
    hook.rerender({ st: fl({ phase: 'done', success: true }) });
    expect(hook.result.current.startedType).toBe('smarthub');
    expect(hook.result.current.recoverAgainOrigin).toBeNull();
  });
});
