import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getAssistRouteCapability,
  installAssistTransport,
  isAssistMode,
  isAssistRequestAllowed,
  isAssistTopicAllowed,
  isAssistViewOnly,
  type AssistContextLike,
  type AssistExportResultLike,
  type AssistRestRequestLike,
  type AssistRestResponseLike,
  type AssistTransportLike,
} from '../../api/assistTransport';
import {
  authFetchWithStatus,
  deleteService,
  fetchService,
  isLocalhostUnreachable,
  patchService,
  pingService,
  postService,
  postServiceBytes,
  postServiceForm,
  putService,
  putServiceBytes,
  resolveAuthWs,
  resolveHttp,
  resolveWs,
  setForceLanMode,
  tokenParam,
} from '../../api/service';
import { downloadDiagnosticsReportResult, downloadSupportBundleResult } from '../../api/diagnostics';
import { cloudLogin, uploadCloudAvatar } from '../../api/cloud';
import { exportProfile } from '../../api/profiles';
import { allocatePanelDevice, claimPanelPhonePairing, claimPanelPhonePairingLan } from '../../api/panel';
import { getPublicAccount } from '../../api/account';
import { directApiBackend } from '../../api/directApiBackend';
import { getLeaderboard } from '../../api/nexusApi';
import { fetchStagedFile } from '../../api/mediaLibrary';
import { linkRecoveryLocally } from '../../app/public/linkRecoveryLocally';
import { fetchDownloadManifest } from '../../lib/downloads';
import { createSandboxWorker, resolveModuleBlob } from '../../sandbox/opaqueWorker';
import { getToken } from '../../api/auth';
import { fpsGameArtUrl } from '../../api/fps';
import { storeMediaUrl } from '../../api/storeMedia';
import { triggerLaunch, isLaunching, resolveLaunch } from '../../hooks/useServiceLaunch';
import { openExternalUrl } from '../../sandbox/ui/openExternal';
import { relayFetch } from '../../api/relayHttp';
import { RelayChannel } from '../../hooks/relayChannel';
import { openRtcDirect } from '../../api/rtcDirect';
import { buildEntries } from '../../search/providers';
import type { CommandContext } from '../../search/types';

function createFakeTransport(overrides: Partial<AssistTransportLike> = {}): {
  transport: AssistTransportLike;
  viewRequests: AssistRestRequestLike[];
  changeRequests: AssistRestRequestLike[];
  exportCalls: Array<{ kind: string; path: string }>;
  liveFrames: Uint8Array[];
} {
  const viewRequests: AssistRestRequestLike[] = [];
  const changeRequests: AssistRestRequestLike[] = [];
  const exportCalls: Array<{ kind: string; path: string }> = [];
  const liveFrames: Uint8Array[] = [];

  const transport: AssistTransportLike = {
    sessionId: '11111111-1111-4111-8111-111111111111',
    brandId: 'ibuypower',
    brandName: 'iBUYPOWER',
    webCommit: 'a'.repeat(40),
    bundleIntegrityDigest: 'sha384-test',
    getGrantState: () => ({
      granted: false,
      grantEpoch: 0,
      changeChallengeId: null,
      lastChangeSeq: 0,
      cooldownRetryAfterSec: null,
    }),
    requestView: async (req): Promise<AssistRestResponseLike> => {
      viewRequests.push(req);
      if (req.path === '/ping') {
        return {
          id: viewRequests.length,
          status: 200,
          body: JSON.stringify({ service: 'nexus', version: '2.4.0', initialized: true, platform: 'windows' }),
          contentType: 'application/json',
        };
      }
      return {
        id: viewRequests.length,
        status: 200,
        body: JSON.stringify({ ok: true, path: req.path }),
        contentType: 'application/json',
      };
    },
    requestChange: async (req): Promise<AssistRestResponseLike> => {
      changeRequests.push(req);
      return { id: 1, status: 403, body: JSON.stringify({ error: 'no_write_grant' }), contentType: 'application/json' };
    },
    requestWriteGrant: async () => undefined,
    downloadExport: async (kind, path): Promise<AssistExportResultLike> => {
      exportCalls.push({ kind, path });
      throw new Error('Export rejected by host (HTTP 501): {"error":"chunked_export_not_implemented"}');
    },
    sendLiveFrame: async (plaintext) => {
      liveFrames.push(plaintext);
    },
    onLiveMessage: () => () => undefined,
    onGrantStateChange: () => () => undefined,
    endSession: async () => undefined,
    ...overrides,
  };

  return { transport, viewRequests, changeRequests, exportCalls, liveFrames };
}

const FAKE_CONTEXT: AssistContextLike = {
  sessionId: '11111111-1111-4111-8111-111111111111',
  brandId: 'ibuypower',
  brandName: 'iBUYPOWER',
  reportedManufacturer: 'iBUYPOWER',
  reportedModel: 'Y70 Touch Infinite',
  proofLevel: 1,
  webCommit: 'a'.repeat(40),
  serviceVersion: '2.4.0',
};

describe('Assist mode transport routing and fail-closed isolation', () => {
  let uninstall: (() => void) | null = null;
  const origFetch = globalThis.fetch;
  const origWebSocket = globalThis.WebSocket;

  afterEach(() => {
    uninstall?.();
    uninstall = null;
    resolveLaunch();
    setForceLanMode(false);
    globalThis.fetch = origFetch;
    globalThis.WebSocket = origWebSocket;
    vi.restoreAllMocks();
  });

  it('routes View GETs and ping through AssistDashboardTransport without calling global fetch or WebSocket', async () => {
    const fetchSpy = vi.fn(() => {
      throw new Error('global fetch must not be called in assist mode');
    });
    const wsSpy = vi.fn(() => {
      throw new Error('global WebSocket must not be called in assist mode');
    });
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    globalThis.WebSocket = wsSpy as unknown as typeof WebSocket;

    const { transport, viewRequests, changeRequests } = createFakeTransport();
    uninstall = installAssistTransport(transport, FAKE_CONTEXT);

    expect(isAssistMode()).toBe(true);
    expect(isAssistViewOnly()).toBe(true);
    expect(isLocalhostUnreachable()).toBe(true);
    expect(resolveHttp('/system/specs')).toBe('');
    expect(resolveWs('/ws')).toBe('');
    expect(tokenParam()).toBe('');
    await expect(resolveAuthWs('/ws')).rejects.toThrow(/assist mode/i);

    const ping = await pingService();
    expect(ping).toMatchObject({ service: 'nexus', version: '2.4.0', initialized: true });

    const specs = await fetchService<{ ok: boolean; path: string }>('/system/specs');
    expect(specs).toEqual({ ok: true, path: '/system/specs' });

    const installedApps = await fetchService<{ ok: boolean; path: string }>('/apps-api/installed');
    expect(installedApps).toEqual({ ok: true, path: '/apps-api/installed' });

    expect(viewRequests.map((r) => r.path)).toEqual(['/ping', '/system/specs', '/apps-api/installed']);
    expect(changeRequests).toHaveLength(0);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(wsSpy).not.toHaveBeenCalled();
  });

  it('fails closed on all mutating calls, uploads, SupportNever, and unmatched routes in Phase 1', async () => {
    const fetchSpy = vi.fn(() => {
      throw new Error('global fetch must not be called in assist mode');
    });
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const { transport, viewRequests, changeRequests } = createFakeTransport();
    uninstall = installAssistTransport(transport, FAKE_CONTEXT);

    expect(await postService('/cooling/fans', { speed: 50 })).toBeNull();
    expect(await putService('/lighting/brightness', { value: 50 })).toBeNull();
    expect(await patchService('/preferences', { themeMode: 'dark' })).toBeNull();
    expect(await deleteService('/diagnostics/alerts/1')).toBeNull();
    expect(await authFetchWithStatus('/cooling/curves', { method: 'POST', body: {} })).toEqual({
      response: null,
      status: 403,
    });

    const form = new FormData();
    expect(await postServiceForm('/tryx/media', form)).toBeNull();
    expect(await postServiceBytes('/devices/nzxt-kraken/lcd/image', new Uint8Array([1, 2]), 'application/octet-stream')).toBeNull();
    expect(await putServiceBytes('/system/preview', new Uint8Array([1, 2]), 'image/png')).toBeNull();

    const blockedPaths = [
      '/cloud/accounts',
      '/onboarding',
      '/update/status',
      '/devices/firmware/status',
      '/panel/phone/claim',
      '/gallery/items',
      '/media/stage',
      '/apps-api/dispatch',
      '/diagnostics/open-logs',
      '/diagnostics/events/open-viewer',
      '/diagnostics/devices/open-manager',
      '/monitoring/process-kill',
      '/pair',
      '/Pair/',
      '/profiles/p1/export',
      '/preferences',
      '/diagnostics/incidents',
      '/unmatched/unknown/path',
    ];
    for (const p of blockedPaths) {
      expect(isAssistRequestAllowed('GET', p, false), `${p} must be refused`).toBe(false);
      const res = await authFetchWithStatus(p);
      expect(res).toEqual({ response: null, status: 403 });
    }

    expect(getAssistRouteCapability('GET', '/profiles/p1/export')).toBe('Never');
    expect(viewRequests).toHaveLength(0);
    expect(changeRequests).toHaveLength(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('blocks direct fetch/WebSocket/worker/protocol/URL bypass sinks and defense-in-depth transports (H2, L4)', async () => {
    const fetchSpy = vi.fn(() => {
      throw new Error('global fetch must not be called in assist mode');
    });
    const wsSpy = vi.fn(() => {
      throw new Error('global WebSocket must not be called in assist mode');
    });
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => {
      throw new Error('window.open must not be called in assist mode');
    });
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    globalThis.WebSocket = wsSpy as unknown as typeof WebSocket;

    const { transport } = createFakeTransport();
    uninstall = installAssistTransport(transport, FAKE_CONTEXT);

    expect(await getToken()).toBe('');
    expect(await cloudLogin('a@b.com', 'pw')).toEqual({ status: 403, body: null });
    expect(await uploadCloudAvatar(new Blob(['x']))).toBeNull();
    await exportProfile('p1', 'Main');
    expect(await allocatePanelDevice()).toBeNull();
    expect(await claimPanelPhonePairing('tok')).toBeNull();
    expect(await claimPanelPhonePairingLan('192.168.1.5', '9400', 'tok')).toBeNull();
    expect(await getPublicAccount('alice')).toEqual({ status: 'error' });
    expect(await directApiBackend.login('a@b.com', 'pw')).toEqual({ status: 403, body: null });
    expect(await getLeaderboard()).toBeNull();
    expect(await fetchStagedFile('http://localhost:9400/media/stage/1/raw', 'a.png')).toBeNull();
    expect(await linkRecoveryLocally('tok')).toBe(false);
    expect(await fetchDownloadManifest()).toBeNull();
    await expect(resolveModuleBlob('blob:test')).rejects.toThrow(/assist mode/i);
    expect(() =>
      createSandboxWorker({
        name: 'test',
        bootPrefix: '',
        modules: [],
        errorMsgType: 'err',
      }),
    ).toThrow(/assist mode/i);

    // H2 sinks: fpsGameArtUrl, storeMediaUrl, triggerLaunch, openExternalUrl
    expect(fpsGameArtUrl('steam:570', true)).toBe('');
    expect(storeMediaUrl('https://cdn.example.com/banner.png')).toBe('');
    expect(storeMediaUrl('/apps-api/store/media/icon.png')).toBe('');
    triggerLaunch();
    expect(isLaunching()).toBe(false);
    expect(document.querySelector('iframe')).toBeNull();
    await openExternalUrl('https://hellonexus.com/docs');
    expect(openSpy).not.toHaveBeenCalled();

    // H2: Command palette excludes Discord, update-modal, pairing, and Never views
    const fakeCmdCtx = {
      t: (k: string) => k,
      online: true,
      platform: 'windows',
      host: {
        goView: vi.fn(),
        openPairPhone: vi.fn(),
      },
      settings: {
        themeMode: 'dark',
        backgroundMode: 'flat',
        accentColor: '#00aaff',
        language: 'en',
        updateMode: 'always',
        updateChannel: 'production',
      },
      updateSettings: vi.fn(),
      profiles: [{ id: 'p1', name: 'Default' }],
      activeProfileId: 'p1',
      switchProfile: vi.fn(),
      devices: [],
      displays: [],
      live: {
        devices: [],
        displays: [],
        lightingDevices: [],
        smartLights: [],
        coolingCurves: [],
        sensorAlerts: [],
      },
    } as unknown as CommandContext;
    const paletteEntries = buildEntries(fakeCmdCtx);
    expect(paletteEntries.some((e) => e.id === 'open:discord-invite')).toBe(false);
    expect(paletteEntries.some((e) => e.id === 'open:check-updates')).toBe(false);
    expect(paletteEntries.some((e) => e.id === 'open:add-widget')).toBe(false);
    expect(paletteEntries.some((e) => e.id.startsWith('remote:'))).toBe(false);
    expect(paletteEntries.some((e) => e.id === 'nav:gallery' || e.id === 'nav:account')).toBe(false);
    expect(paletteEntries.some((e) => e.id === 'nav:devices/firmware')).toBe(false);
    expect(paletteEntries.some((e) => e.id === 'settings:hotkeys' || e.id === 'settings:privacy')).toBe(false);

    // L4 defense-in-depth: relayFetch, RelayChannel, openRtcDirect fail closed
    await expect(relayFetch('tok', 'wss://relay.hellonexus.com', 'GET', '/ping')).rejects.toThrow(/assist mode/i);
    const ch = new RelayChannel('wss://relay.hellonexus.com', 'tok');
    await ch.connect();
    expect(ch.readyState).toBe(RelayChannel.CLOSED);
    await expect(openRtcDirect('tok')).rejects.toThrow(/assist mode/i);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(wsSpy).not.toHaveBeenCalled();
  });

  it('routes support bundle and diagnostics report downloads through chunked export and surfaces errors cleanly', async () => {
    const fetchSpy = vi.fn(() => {
      throw new Error('global fetch must not be called in assist mode');
    });
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const { transport, exportCalls } = createFakeTransport();
    uninstall = installAssistTransport(transport, FAKE_CONTEXT);

    const bundleErr = await downloadSupportBundleResult();
    expect(bundleErr.ok).toBe(false);
    expect(bundleErr.error).toContain('chunked_export_not_implemented');

    const reportErr = await downloadDiagnosticsReportResult();
    expect(reportErr.ok).toBe(false);
    expect(reportErr.error).toContain('chunked_export_not_implemented');

    expect(exportCalls).toEqual([
      { kind: 'support_bundle', path: '/diagnostics/support-bundle/download' },
      { kind: 'diagnostics_report', path: '/diagnostics/report.pdf' },
    ]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('filters WebSocket multiplex topics strictly to the 25 service-allowed exact topics (C2)', () => {
    expect(isAssistTopicAllowed('summary')).toBe(true);
    expect(isAssistTopicAllowed('cooling-curves')).toBe(true);
    expect(isAssistTopicAllowed('cooling-realtime')).toBe(true);
    expect(isAssistTopicAllowed('cooling')).toBe(true);
    expect(isAssistTopicAllowed('diagnostics/alerts')).toBe(true);
    expect(isAssistTopicAllowed('monitoring')).toBe(false);
    expect(isAssistTopicAllowed('panel/phone/presence')).toBe(false);
    expect(isAssistTopicAllowed('sensors')).toBe(false);
    expect(isAssistTopicAllowed('streamdeck')).toBe(false);
    expect(isAssistTopicAllowed('cloud/accounts')).toBe(false);
    expect(isAssistTopicAllowed('hotkeys')).toBe(false);
  });

  it('regression: normal mode uses global fetch for localhost HTTP paths when assist transport is not installed (M2)', async () => {
    expect(isAssistMode()).toBe(false);
    expect(isAssistViewOnly()).toBe(false);
    expect(resolveHttp('/ping')).toMatch(/^https?:\/\/[^/]+\/ping$/);
    expect(resolveWs('/ws')).toMatch(/^wss?:\/\/[^/]+\/ws$/);

    setForceLanMode(true);
    const fetchSpy = vi.fn(async () =>
      new Response(JSON.stringify({ service: 'nexus', version: '2.4.0', initialized: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const ping = await pingService();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String(fetchSpy.mock.calls[0]?.[0])).toContain('/ping');
    expect(ping).toMatchObject({ service: 'nexus', version: '2.4.0', initialized: true });
  });
});
