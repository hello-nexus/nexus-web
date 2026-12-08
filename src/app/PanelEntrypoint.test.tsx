import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PANEL_DEVICE_ID_KEY } from './panelRouting';

const allocateMock = vi.fn();
const patchMock = vi.fn();
const claimMock = vi.fn();
const confirmMock = vi.fn();
const storePhoneTokenMock = vi.fn();
let sessionToken: string | null = null;
const multiplexCalls: unknown[][] = [];

vi.mock('../api/panel', () => ({
  allocatePanelDeviceWithStatus: (...args: unknown[]) => allocateMock(...args),
  patchPanelDeviceWithStatus: (...args: unknown[]) => patchMock(...args),
  claimPanelPhonePairing: (...args: unknown[]) => claimMock(...args),
  confirmPanelPhonePairing: (...args: unknown[]) => confirmMock(...args),
}));

vi.mock('../api/auth', () => ({
  storePhoneToken: (...args: unknown[]) => storePhoneTokenMock(...args),
  // pairedPcs.ts's migration check reads these - no legacy single-slot token
  // to migrate in any of these tests.
  hasSessionToken: () => false,
  getTokenSync: () => sessionToken,
}));

// PanelApp + simulator drag in the whole panel tree; replace with
// sentinel divs so the test only exercises PanelEntrypoint's state machine.
let missingRecord: { capabilities?: Record<string, unknown> } | null = null;
let missingServiceSurface: string | undefined;
let loadedRecordSurface = 'q60';
vi.mock('../panel/PanelApp', () => ({
  default: ({ deviceId, onRecordMissing, onRecordSurface }: {
    deviceId: string;
    onRecordMissing?: (r: unknown, serviceSurface?: string) => void;
    onRecordSurface?: (s: string) => void;
  }) => (
    <div data-testid="panel-app" data-device-id={deviceId}>
      <button data-testid="report-missing" onClick={() => onRecordMissing?.(missingRecord, missingServiceSurface)} />
      <button data-testid="report-surface" onClick={() => onRecordSurface?.(loadedRecordSurface)} />
    </div>
  ),
}));

vi.mock('../panel/embed/PanelSimulatorContent', () => ({
  PanelSimulatorContent: () => <div data-testid="panel-simulator" />,
}));

vi.mock('../hooks/useMultiplexSocket', () => ({
  MultiplexContext: { Provider: ({ children }: { children: React.ReactNode }) => <>{children}</> },
  useMultiplexConnection: (...args: unknown[]) => { multiplexCalls.push(args); return null; },
}));

vi.mock('../hooks/useUiSettings', () => ({
  UiSettingsProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('./monitoringBridge', () => ({
  useMonitoringStoreBridge: () => {},
}));

import { PanelEntrypoint } from './PanelEntrypoint';

const STALE_ID = 'STALE_DEVICE_ID';
const FRESH_ID = 'FRESH_DEVICE_ID';

beforeEach(() => {
  allocateMock.mockReset();
  patchMock.mockReset();
  claimMock.mockReset();
  confirmMock.mockReset();
  storePhoneTokenMock.mockReset();
  missingRecord = null;
  missingServiceSurface = undefined;
  loadedRecordSurface = 'q60';
  multiplexCalls.length = 0;
  // history.replaceState is called by finish(); spy so we can assert the
  // redirect to /panel/<id> happened without polluting jsdom navigation.
  vi.spyOn(window.history, 'replaceState').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  delete (window as { nexusNative?: unknown }).nexusNative;
});

describe('PanelEntrypoint allocate-or-recover', () => {
  it('reallocates when the cached device id 404s on the server', async () => {
    // HAR-captured repro: localStorage carries an id from a previous session
    // but the server has lost the record.
    localStorage.setItem(PANEL_DEVICE_ID_KEY, STALE_ID);
    patchMock.mockResolvedValueOnce({ ok: false, status: 404 });
    allocateMock.mockResolvedValueOnce({
      ok: true,
      record: { id: FRESH_ID },
    });

    render(
      <PanelEntrypoint
        initialDeviceId={null}
        isPhonePair={false}
        pairToken={null}
        pairDeviceId={null}
        pairSpki={null}
      />,
    );

    await waitFor(() => expect(allocateMock).toHaveBeenCalledTimes(1));
    expect(patchMock).toHaveBeenCalledWith(STALE_ID, expect.any(Object));
    await waitFor(() =>
      expect(screen.getByTestId('panel-app').getAttribute('data-device-id'))
        .toBe(FRESH_ID),
    );
    expect(localStorage.getItem(PANEL_DEVICE_ID_KEY)).toBe(FRESH_ID);
    expect(window.history.replaceState).toHaveBeenCalledWith(
      null,
      '',
      expect.stringContaining(`/panel/${FRESH_ID}`),
    );
  });

  it('carries the kiosk frame-pacing hint into the device URL', async () => {
    window.history.pushState(null, '', '/panel?displayHz=60&backdrop=desktop');
    try {
      allocateMock.mockResolvedValueOnce({ ok: true, record: { id: FRESH_ID } });
      render(
        <PanelEntrypoint
          initialDeviceId={null}
          isPhonePair={false}
          pairToken={null}
          pairDeviceId={null}
          pairSpki={null}
        />,
      );
      await waitFor(() => expect(window.history.replaceState).toHaveBeenCalledWith(
        null,
        '',
        expect.stringMatching(new RegExp(`/panel/${FRESH_ID}\\?displayHz=60$`)),
      ));
    } finally {
      window.history.pushState(null, '', '/');
    }
  });

  it('keeps the cached device id when the patch verify succeeds', async () => {
    localStorage.setItem(PANEL_DEVICE_ID_KEY, STALE_ID);
    patchMock.mockResolvedValueOnce({
      ok: true,
      record: { id: STALE_ID },
    });

    render(
      <PanelEntrypoint
        initialDeviceId={null}
        isPhonePair={false}
        pairToken={null}
        pairDeviceId={null}
        pairSpki={null}
      />,
    );

    await waitFor(() => expect(patchMock).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.getByTestId('panel-app').getAttribute('data-device-id'))
        .toBe(STALE_ID),
    );
    expect(allocateMock).not.toHaveBeenCalled();
    expect(localStorage.getItem(PANEL_DEVICE_ID_KEY)).toBe(STALE_ID);
  });

  it('keeps the cached device id on a transient non-404 failure', async () => {
    // 401 / network blip must not burn the cached record; auto-reallocating
    // on every transient hiccup would churn device records.
    localStorage.setItem(PANEL_DEVICE_ID_KEY, STALE_ID);
    patchMock.mockResolvedValueOnce({ ok: false, status: 401 });

    render(
      <PanelEntrypoint
        initialDeviceId={null}
        isPhonePair={false}
        pairToken={null}
        pairDeviceId={null}
        pairSpki={null}
      />,
    );

    await waitFor(() => expect(patchMock).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.getByTestId('panel-app').getAttribute('data-device-id'))
        .toBe(STALE_ID),
    );
    expect(allocateMock).not.toHaveBeenCalled();
    expect(localStorage.getItem(PANEL_DEVICE_ID_KEY)).toBe(STALE_ID);
  });

  it('keeps each PC\'s device id across switches on a shared origin', async () => {
    const renderEntry = () => render(
      <PanelEntrypoint
        initialDeviceId={null}
        isPhonePair={false}
        pairToken={null}
        pairDeviceId={null}
        pairSpki={null}
      />,
    );
    try {
      sessionToken = 'token-pc-a';
      allocateMock.mockResolvedValueOnce({ ok: true, record: { id: 'id-pc-a' } });
      renderEntry();
      await waitFor(() => expect(screen.getByTestId('panel-app').getAttribute('data-device-id')).toBe('id-pc-a'));
      cleanup();

      sessionToken = 'token-pc-b';
      patchMock.mockResolvedValueOnce({ ok: false, status: 404 });
      allocateMock.mockResolvedValueOnce({ ok: true, record: { id: 'id-pc-b' } });
      renderEntry();
      await waitFor(() => expect(screen.getByTestId('panel-app').getAttribute('data-device-id')).toBe('id-pc-b'));
      cleanup();

      sessionToken = 'token-pc-a';
      patchMock.mockResolvedValueOnce({ ok: true, record: { id: 'id-pc-a' } });
      renderEntry();
      await waitFor(() => expect(screen.getByTestId('panel-app').getAttribute('data-device-id')).toBe('id-pc-a'));
      expect(patchMock).toHaveBeenLastCalledWith('id-pc-a', expect.any(Object));
      expect(allocateMock).toHaveBeenCalledTimes(2);
    } finally {
      sessionToken = null;
      localStorage.clear();
    }
  });

  it('allocates fresh when nothing is cached', async () => {
    allocateMock.mockResolvedValueOnce({
      ok: true,
      record: { id: FRESH_ID },
    });

    render(
      <PanelEntrypoint
        initialDeviceId={null}
        isPhonePair={false}
        pairToken={null}
        pairDeviceId={null}
        pairSpki={null}
      />,
    );

    // Allocating state shows a bare spinner - no "Registering panel..." text.
    expect(screen.getByRole('img', { name: 'common.loading' })).toBeInTheDocument();
    expect(screen.queryByText(/registering/i)).toBeNull();

    await waitFor(() => expect(allocateMock).toHaveBeenCalledTimes(1));
    expect(patchMock).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.getByTestId('panel-app').getAttribute('data-device-id'))
        .toBe(FRESH_ID),
    );
    expect(localStorage.getItem(PANEL_DEVICE_ID_KEY)).toBe(FRESH_ID);
  });

  // jsdom's 1024x768 viewport reads as a phone, like a Y70 kiosk before KWin moves it.
  it('registers with the host surface hint and withholds the off-panel viewport', async () => {
    allocateMock.mockResolvedValueOnce({ ok: true, record: { id: FRESH_ID } });

    render(
      <PanelEntrypoint
        initialDeviceId={null}
        isPhonePair={false}
        pairToken={null}
        pairDeviceId={null}
        pairSpki={null}
        surfaceHint="y70"
      />,
    );

    await waitFor(() => expect(allocateMock).toHaveBeenCalledTimes(1));
    expect(allocateMock).toHaveBeenCalledWith({ surface: 'y70' });
  });

  it('drops a cached non-y70 record on a y70-hinted load and allocates', async () => {
    localStorage.setItem(PANEL_DEVICE_ID_KEY, STALE_ID);
    patchMock.mockResolvedValueOnce({ ok: true, record: { id: STALE_ID, capabilities: { surface: 'phone' } } });
    allocateMock.mockResolvedValueOnce({ ok: true, record: { id: FRESH_ID } });

    render(
      <PanelEntrypoint
        initialDeviceId={null}
        isPhonePair={false}
        pairToken={null}
        pairDeviceId={null}
        pairSpki={null}
        surfaceHint="y70"
      />,
    );

    await waitFor(() =>
      expect(screen.getByTestId('panel-app').getAttribute('data-device-id')).toBe(FRESH_ID),
    );
    expect(patchMock).toHaveBeenCalledWith(STALE_ID, {});
    expect(allocateMock).toHaveBeenCalledWith({ surface: 'y70' });
    expect(localStorage.getItem(PANEL_DEVICE_ID_KEY)).toBe(FRESH_ID);
  });

  it('keeps a cached y70 record on a y70-hinted load', async () => {
    localStorage.setItem(PANEL_DEVICE_ID_KEY, STALE_ID);
    patchMock.mockResolvedValueOnce({ ok: true, record: { id: STALE_ID, capabilities: { surface: 'y70' } } });

    render(
      <PanelEntrypoint
        initialDeviceId={null}
        isPhonePair={false}
        pairToken={null}
        pairDeviceId={null}
        pairSpki={null}
        surfaceHint="y70"
      />,
    );

    await waitFor(() =>
      expect(screen.getByTestId('panel-app').getAttribute('data-device-id')).toBe(STALE_ID),
    );
    expect(allocateMock).not.toHaveBeenCalled();
  });

  it('adopts and stamps a cached record with no surface on a y70-hinted load', async () => {
    localStorage.setItem(PANEL_DEVICE_ID_KEY, STALE_ID);
    patchMock.mockResolvedValueOnce({ ok: true, record: { id: STALE_ID } });
    patchMock.mockResolvedValueOnce({ ok: true, record: { id: STALE_ID } });

    render(
      <PanelEntrypoint
        initialDeviceId={null}
        isPhonePair={false}
        pairToken={null}
        pairDeviceId={null}
        pairSpki={null}
        surfaceHint="y70"
      />,
    );
    await waitFor(() =>
      expect(screen.getByTestId('panel-app').getAttribute('data-device-id')).toBe(STALE_ID),
    );
    expect(patchMock).toHaveBeenNthCalledWith(1, STALE_ID, {});
    expect(patchMock).toHaveBeenNthCalledWith(2, STALE_ID, { capabilities: { surface: 'y70' } });
    expect(allocateMock).not.toHaveBeenCalled();
  });

  it('keeps the cache on a y70-hinted load when verify fails non-404', async () => {
    localStorage.setItem(PANEL_DEVICE_ID_KEY, STALE_ID);
    patchMock.mockResolvedValueOnce({ ok: false, status: 500 });

    render(
      <PanelEntrypoint
        initialDeviceId={null}
        isPhonePair={false}
        pairToken={null}
        pairDeviceId={null}
        pairSpki={null}
        surfaceHint="y70"
      />,
    );
    await waitFor(() =>
      expect(screen.getByTestId('panel-app').getAttribute('data-device-id')).toBe(STALE_ID),
    );
    expect(allocateMock).not.toHaveBeenCalled();
  });

  it('drops a cached record of another surface on a q60-hinted load and allocates q60', async () => {
    localStorage.setItem(PANEL_DEVICE_ID_KEY, STALE_ID);
    patchMock.mockResolvedValueOnce({ ok: true, record: { id: STALE_ID, capabilities: { surface: 'phone' } } });
    allocateMock.mockResolvedValueOnce({ ok: true, record: { id: FRESH_ID } });

    render(
      <PanelEntrypoint
        initialDeviceId={null}
        isPhonePair={false}
        pairToken={null}
        pairDeviceId={null}
        pairSpki={null}
        surfaceHint="q60"
      />,
    );

    await waitFor(() =>
      expect(screen.getByTestId('panel-app').getAttribute('data-device-id')).toBe(FRESH_ID),
    );
    expect(patchMock).toHaveBeenCalledWith(STALE_ID, {});
    expect(allocateMock).toHaveBeenCalledWith(expect.objectContaining({ surface: 'q60' }));
    expect(localStorage.getItem(PANEL_DEVICE_ID_KEY)).toBe(FRESH_ID);
  });

  it('keeps a cached q60 record on a q60-hinted load', async () => {
    localStorage.setItem(PANEL_DEVICE_ID_KEY, STALE_ID);
    patchMock.mockResolvedValueOnce({ ok: true, record: { id: STALE_ID, capabilities: { surface: 'q60' } } });

    render(
      <PanelEntrypoint
        initialDeviceId={null}
        isPhonePair={false}
        pairToken={null}
        pairDeviceId={null}
        pairSpki={null}
        surfaceHint="q60"
      />,
    );

    await waitFor(() =>
      expect(screen.getByTestId('panel-app').getAttribute('data-device-id')).toBe(STALE_ID),
    );
    expect(patchMock).toHaveBeenCalledTimes(1);
    expect(allocateMock).not.toHaveBeenCalled();
  });

  it('sends viewport capabilities in the verify patch on an unhinted load', async () => {
    localStorage.setItem(PANEL_DEVICE_ID_KEY, STALE_ID);
    patchMock.mockResolvedValueOnce({ ok: true, record: { id: STALE_ID } });

    render(
      <PanelEntrypoint
        initialDeviceId={null}
        isPhonePair={false}
        pairToken={null}
        pairDeviceId={null}
        pairSpki={null}
      />,
    );
    await waitFor(() => expect(patchMock).toHaveBeenCalledTimes(1));
    const sent = patchMock.mock.calls[0][1] as { capabilities?: { surface?: string; cssWidth?: number } };
    expect(sent.capabilities?.surface).toBeDefined();
    expect(sent.capabilities?.cssWidth).toBeGreaterThan(0);
  });
});

describe('PanelEntrypoint failure gate', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('offers a Find your computer escape and calls the native bridge', async () => {
    // Native wrapper present: the gate is otherwise a dead end inside the app.
    const findComputer = vi.fn();
    (window as { nexusNative?: { findComputer: () => void } }).nexusNative = { findComputer };
    allocateMock.mockResolvedValueOnce({ ok: false, status: 500 });

    render(
      <PanelEntrypoint
        initialDeviceId={null}
        isPhonePair={false}
        pairToken={null}
        pairDeviceId={null}
        pairSpki={null}
      />,
    );

    await screen.findByText('panel.gate.fail.serviceHeadline');
    fireEvent.click(screen.getByRole('button', { name: 'panel.gate.findComputer' }));
    expect(findComputer).toHaveBeenCalledTimes(1);
  });

  it('hides the Find your computer escape outside the native app', async () => {
    allocateMock.mockResolvedValueOnce({ ok: false, status: 500 });

    render(
      <PanelEntrypoint
        initialDeviceId={null}
        isPhonePair={false}
        pairToken={null}
        pairDeviceId={null}
        pairSpki={null}
      />,
    );

    await screen.findByRole('button', { name: 'panel.gate.retry' });
    expect(screen.queryByRole('button', { name: 'panel.gate.findComputer' })).toBeNull();
  });

  it('offers a Pair again escape when a stored paired-PC token is rejected (not a fresh claim)', async () => {
    // Routes to the wrapper's pairing surface, NOT a bare /r/pair link:
    // PairRedirect rejects that as an invalid link with no host/pair params.
    const findComputer = vi.fn();
    (window as { nexusNative?: { findComputer: () => void } }).nexusNative = { findComputer };
    allocateMock.mockResolvedValueOnce({ ok: false, status: 401 });

    render(
      <PanelEntrypoint
        initialDeviceId={null}
        isPhonePair={false}
        pairToken={null}
        pairDeviceId={null}
        pairSpki={null}
      />,
    );

    const button = await screen.findByRole('button', { name: 'connection.sessionRevoked.pairAgain' });
    fireEvent.click(button);
    expect(findComputer).toHaveBeenCalledTimes(1);
    expect(document.querySelector('a[href="/r/pair"]')).toBeNull();
  });

  it('shows the waiting gate with copy and an immediate escape, not a bare spinner', async () => {
    vi.useFakeTimers();
    const findComputer = vi.fn();
    (window as { nexusNative?: { findComputer: () => void } }).nexusNative = { findComputer };
    // Never settles: the gate must stay usable while the request hangs.
    allocateMock.mockImplementationOnce(() => new Promise(() => {}));

    render(
      <PanelEntrypoint
        initialDeviceId={null}
        isPhonePair={false}
        pairToken={null}
        pairDeviceId={null}
        pairSpki={null}
      />,
    );

    // The ESCAPE is live from the first frame - a connect the user wants out
    // of must be escapable immediately, not after the slow window elapses.
    expect(screen.getByText('panel.gate.connecting')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'panel.gate.findComputer' }));
    expect(findComputer).toHaveBeenCalledTimes(1);
    // Retry issues a second allocate, so it waits: a frame-one tap would
    // orphan the device record the in-flight one is about to create.
    expect(screen.queryByRole('button', { name: 'panel.gate.retry' })).toBeNull();
    expect(screen.queryByText('panel.gate.slow')).toBeNull();

    await act(async () => { vi.advanceTimersByTime(4000); });

    expect(screen.getByText('panel.gate.slow')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'panel.gate.retry' })).toBeInTheDocument();
  });

  it('withholds Retry while the QR claim is in flight', async () => {
    vi.useFakeTimers();
    (window as { nexusNative?: { findComputer: () => void } }).nexusNative = { findComputer: vi.fn() };
    // Claiming has no cancellable effect: a Retry here would abandon this
    // promise and let it setState over a mounted panel.
    claimMock.mockImplementationOnce(() => new Promise(() => {}));

    render(
      <PanelEntrypoint
        initialDeviceId={null}
        isPhonePair
        pairToken="pair-token"
        pairDeviceId={null}
        pairSpki={null}
      />,
    );

    await act(async () => { vi.advanceTimersByTime(4000); });

    expect(screen.getByText('panel.gate.slow')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'panel.gate.retry' })).toBeNull();
    expect(screen.getByRole('button', { name: 'panel.gate.findComputer' })).toBeInTheDocument();
  });

  it('hides the Pair again escape when the 401 happens during a fresh QR claim\'s own allocate step', async () => {
    claimMock.mockResolvedValueOnce({ paired: true, token: 'fresh-token', machineName: 'Tower' });
    allocateMock.mockResolvedValueOnce({ ok: false, status: 401 });

    render(
      <PanelEntrypoint
        initialDeviceId={null}
        isPhonePair
        pairToken="pair-token"
        pairDeviceId={null}
        pairSpki={null}
      />,
    );

    await screen.findByRole('button', { name: 'panel.gate.retry' });
    expect(screen.queryByText('connection.sessionRevoked.pairAgain')).toBeNull();
  });
});

describe('PanelEntrypoint QR claim with host approval', () => {
  const pendingClaim = {
    paired: false,
    token: '',
    error: '',
    needsApproval: true,
    requestId: 'req-1',
    sas: '123456',
    machineName: 'DESK',
  };

  function renderClaim() {
    return render(
      <PanelEntrypoint
        initialDeviceId={null}
        isPhonePair
        pairToken="qr-token"
        pairDeviceId={null}
        pairSpki={null}
      />,
    );
  }

  it('shows the number while the host decides, then finishes like a direct mint', async () => {
    let answer: (v: unknown) => void = () => {};
    claimMock.mockResolvedValueOnce(pendingClaim);
    confirmMock.mockReturnValueOnce(new Promise(resolve => { answer = resolve; }));
    allocateMock.mockResolvedValueOnce({ ok: true, record: { id: FRESH_ID } });

    renderClaim();

    expect(await screen.findByText('123456')).toBeTruthy();
    expect(screen.getByText('panel.gate.approval.body')).toBeTruthy();
    expect(storePhoneTokenMock).not.toHaveBeenCalled();
    expect(confirmMock).toHaveBeenCalledWith('req-1');

    answer({ status: 'approved', token: 'sess-token', machineName: 'DESK' });

    await waitFor(() => expect(storePhoneTokenMock).toHaveBeenCalledWith('sess-token'));
    await waitFor(() =>
      expect(screen.getByTestId('panel-app').getAttribute('data-device-id')).toBe(FRESH_ID),
    );
    expect(localStorage.getItem('nexus_phone_panel_pwa')).not.toBeNull();
  });

  it('shows denied when the host refuses', async () => {
    claimMock.mockResolvedValueOnce(pendingClaim);
    confirmMock.mockResolvedValueOnce({ status: 'denied' });
    renderClaim();
    expect(await screen.findByText('panel.gate.fail.deniedHeadline')).toBeTruthy();
    expect(storePhoneTokenMock).not.toHaveBeenCalled();
    expect(allocateMock).not.toHaveBeenCalled();
  });

  it('shows expired when the request lapses', async () => {
    claimMock.mockResolvedValueOnce(pendingClaim);
    confirmMock.mockResolvedValueOnce({ status: 'expired' });
    renderClaim();
    expect(await screen.findByText('panel.gate.fail.expiredHeadline')).toBeTruthy();
  });

  it('shows the update message for update_required', async () => {
    claimMock.mockResolvedValueOnce({ paired: false, token: '', error: 'update_required' });
    renderClaim();
    expect(await screen.findByText('panel.gate.fail.updateRequiredHeadline')).toBeTruthy();
    expect(confirmMock).not.toHaveBeenCalled();
  });

  it('treats a pending claim without a number as a protocol error', async () => {
    claimMock.mockResolvedValueOnce({ ...pendingClaim, sas: '' });
    renderClaim();
    expect(await screen.findByText('panel.gate.fail.expiredHeadline')).toBeTruthy();
    expect(confirmMock).not.toHaveBeenCalled();
  });

  it('tells the PC to drop the request when the gate unmounts mid-approval', async () => {
    claimMock.mockResolvedValueOnce(pendingClaim);
    confirmMock.mockReturnValue(new Promise(() => {}));
    const view = renderClaim();
    await screen.findByText('123456');
    confirmMock.mockClear();
    confirmMock.mockResolvedValue(null);
    view.unmount();
    await waitFor(() => expect(confirmMock).toHaveBeenCalledWith('req-1', false));
  });
});

describe('PanelEntrypoint stale URL record', () => {
  const renderUrlPanel = (isPhonePair = false, surfaceHint: 'q60' | 'y70' | 'phone' | null = 'q60') =>
    render(
      <PanelEntrypoint
        initialDeviceId={STALE_ID}
        isPhonePair={isPhonePair}
        pairToken={null}
        pairDeviceId={null}
        pairSpki={null}
        surfaceHint={surfaceHint}
      />,
    );
  const reportMissing = () => fireEvent.click(screen.getByTestId('report-missing'));

  it('reallocates with Q60 settings and switches id on a 404 for its own record', async () => {
    allocateMock.mockResolvedValueOnce({ ok: true, record: { id: FRESH_ID } });
    renderUrlPanel();
    reportMissing();

    await waitFor(() =>
      expect(screen.getByTestId('panel-app').getAttribute('data-device-id')).toBe(FRESH_ID),
    );
    expect(allocateMock).toHaveBeenCalledTimes(1);
    expect(allocateMock.mock.calls[0][0]).toMatchObject({ surface: 'q60' });
    expect(localStorage.getItem(PANEL_DEVICE_ID_KEY)).toBe(FRESH_ID);
    expect(window.history.replaceState).toHaveBeenCalledWith(null, '', expect.stringContaining(`/panel/${FRESH_ID}`));
  });

  it('takes the type from the record in memory over the viewport guess', async () => {
    missingRecord = { capabilities: { surface: 'y70' } };
    allocateMock.mockResolvedValueOnce({ ok: true, record: { id: FRESH_ID } });
    renderUrlPanel();
    reportMissing();

    await waitFor(() => expect(allocateMock).toHaveBeenCalledTimes(1));
    expect(allocateMock.mock.calls[0][0]).toEqual({ surface: 'y70' });
  });

  it('keeps the id when the allocate fails', async () => {
    allocateMock.mockResolvedValueOnce({ ok: false, status: 0 });
    renderUrlPanel();
    reportMissing();

    await waitFor(() => expect(allocateMock).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('panel-app').getAttribute('data-device-id')).toBe(STALE_ID);
  });

  it('does not reallocate on a phone guess', async () => {
    renderUrlPanel(true, null);
    reportMissing();
    await Promise.resolve();
    expect(allocateMock).not.toHaveBeenCalled();
  });

  it('does not reallocate for a tall page with no record and no hint', async () => {
    const { innerWidth, innerHeight } = window;
    Object.assign(window, { innerWidth: 600, innerHeight: 1800 });
    try {
      renderUrlPanel(false, null);
      reportMissing();
      await Promise.resolve();
      expect(allocateMock).not.toHaveBeenCalled();
    } finally {
      Object.assign(window, { innerWidth, innerHeight });
    }
  });

  it('reallocates a page at the exact Q-series size with no record and no hint', async () => {
    const { innerWidth, innerHeight } = window;
    Object.assign(window, { innerWidth: 720, innerHeight: 1280 });
    try {
      allocateMock.mockResolvedValueOnce({ ok: true, record: { id: FRESH_ID } });
      renderUrlPanel(false, null);
      reportMissing();
      await waitFor(() => expect(allocateMock).toHaveBeenCalledTimes(1));
      expect(allocateMock.mock.calls[0][0]).toMatchObject({ surface: 'q60' });
    } finally {
      Object.assign(window, { innerWidth, innerHeight });
    }
  });

  it('sends the fresh viewport capabilities for a non-q60 surface that matches the guess', async () => {
    const { innerWidth, innerHeight } = window;
    Object.assign(window, { innerWidth: 600, innerHeight: 1800 });
    try {
      missingRecord = { capabilities: { surface: 'y70', cssWidth: 1, cssHeight: 1 } };
      allocateMock.mockResolvedValueOnce({ ok: true, record: { id: FRESH_ID } });
      renderUrlPanel(false, null);
      reportMissing();

      await waitFor(() => expect(allocateMock).toHaveBeenCalledTimes(1));
      expect(allocateMock.mock.calls[0][0]).toMatchObject({ surface: 'y70', cssWidth: 600, cssHeight: 1800 });
    } finally {
      Object.assign(window, { innerWidth, innerHeight });
    }
  });

  it('keeps the capabilities the page last saw when it re-allocates', async () => {
    const caps = { surface: 'q60', grid: '2x4', cssWidth: 720, cssHeight: 1280, dpr: 1.5 };
    missingRecord = { capabilities: caps };
    allocateMock.mockResolvedValueOnce({ ok: true, record: { id: FRESH_ID } });
    renderUrlPanel();
    reportMissing();

    await waitFor(() => expect(allocateMock).toHaveBeenCalledTimes(1));
    expect(allocateMock.mock.calls[0][0]).toEqual(caps);
  });

  it('takes the surface from the service when no record and no hint are in hand', async () => {
    missingServiceSurface = 'q60';
    allocateMock.mockResolvedValueOnce({ ok: true, record: { id: FRESH_ID } });
    renderUrlPanel(false, null);
    reportMissing();

    await waitFor(() => expect(allocateMock).toHaveBeenCalledTimes(1));
    expect(allocateMock.mock.calls[0][0]).toEqual({ surface: 'q60' });
  });

  it.each(['phone', 'monitor', 'desktop'])('does not reallocate when the service names %s', async (surface) => {
    missingServiceSurface = surface;
    renderUrlPanel(false, null);
    reportMissing();
    await Promise.resolve();
    expect(allocateMock).not.toHaveBeenCalled();
  });

  it('makes one attempt per stale id', async () => {
    allocateMock.mockResolvedValue({ ok: false, status: 500 });
    renderUrlPanel();
    reportMissing();
    reportMissing();
    reportMissing();

    await waitFor(() => expect(allocateMock).toHaveBeenCalledTimes(1));
    reportMissing();
    await Promise.resolve();
    expect(allocateMock).toHaveBeenCalledTimes(1);
  });
});

describe('PanelEntrypoint cabled redial', () => {
  const lastWired = () => multiplexCalls[multiplexCalls.length - 1][1];
  const renderPanel = (surfaceHint: 'y70' | null = null) =>
    render(
      <PanelEntrypoint initialDeviceId={STALE_ID} isPhonePair={false} pairToken={null} pairDeviceId={null} pairSpki={null} surfaceHint={surfaceHint} />,
    );

  it('goes cabled once the record says q60, whatever the viewport guess was', () => {
    renderPanel();
    expect(lastWired()).toBe(false);
    fireEvent.click(screen.getByTestId('report-surface'));
    expect(lastWired()).toBe(true);
  });

  it('keeps an uncabled guess for a monitor record', () => {
    loadedRecordSurface = 'monitor';
    renderPanel();
    fireEvent.click(screen.getByTestId('report-surface'));
    expect(multiplexCalls.every(call => call[1] === false)).toBe(true);
  });

  it('keeps a cabled guess for an lcd-wide record', () => {
    loadedRecordSurface = 'lcd-wide';
    renderPanel('y70');
    fireEvent.click(screen.getByTestId('report-surface'));
    expect(multiplexCalls.every(call => call[1] === true)).toBe(true);
  });

  it('stays uncabled for a phone record', () => {
    loadedRecordSurface = 'phone';
    renderPanel();
    fireEvent.click(screen.getByTestId('report-surface'));
    expect(lastWired()).toBe(false);
  });
});
