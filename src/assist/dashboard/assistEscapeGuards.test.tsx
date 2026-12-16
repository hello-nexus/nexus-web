// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import {
  installAssistTransport,
  type AssistContextLike,
  type AssistTransportLike,
} from '../../api/assistTransport';
import { useLightingFrames } from '../../hooks/useLightingFrames';
import { MirrorBackdrop } from '../../panel/widgets/lighting/page/MirrorBackdrop';
import { useCameraCapture } from '../../panel/widgets/camera/useCameraCapture';
import { createWebcamStreamer } from '../../panel/widgets/camera/webcamStreamer';
import { WidgetSettingsBridge } from '../../widgets/settingsBridge';
import { initBuildReloadWatcher, requestBuildCheck } from '../../lib/buildReloadWatcher';
import { recoverFromStaleChunkNow } from '../../lib/staleChunkRecovery';
import { appIconComponent } from '../../components/icons/AppIconImage';

const FAKE_TRANSPORT: AssistTransportLike = {
  sessionId: '55555555-5555-4555-8555-555555555555',
  brandId: 'ibuypower',
  brandName: 'iBUYPOWER',
  webCommit: 'e'.repeat(40),
  bundleIntegrityDigest: 'sha384-guards',
  getGrantState: () => ({
    granted: false,
    grantEpoch: 0,
    changeChallengeId: null,
    lastChangeSeq: 0,
    cooldownRetryAfterSec: null,
  }),
  requestView: async () => ({ id: 1, status: 200, body: '{}' }),
  requestChange: async () => ({ id: 1, status: 403, body: '{}' }),
  requestWriteGrant: async () => undefined,
  downloadExport: async () => {
    throw new Error('not implemented');
  },
  sendLiveFrame: async () => undefined,
  onLiveMessage: () => () => undefined,
  onGrantStateChange: () => () => undefined,
  endSession: async () => undefined,
};

const FAKE_CONTEXT: AssistContextLike = {
  sessionId: '55555555-5555-4555-8555-555555555555',
  brandId: 'ibuypower',
  brandName: 'iBUYPOWER',
  reportedManufacturer: 'iBUYPOWER',
  reportedModel: 'Y70',
  proofLevel: 1,
  webCommit: 'e'.repeat(40),
  serviceVersion: '2.4.0',
};

describe('Assist-mode escape sink guards (Section 4)', () => {
  let uninstall: (() => void) | null = null;
  const origFetch = globalThis.fetch;
  const origWebSocket = globalThis.WebSocket;

  afterEach(() => {
    uninstall?.();
    uninstall = null;
    globalThis.fetch = origFetch;
    globalThis.WebSocket = origWebSocket;
    vi.restoreAllMocks();
  });

  it('gates useLightingFrames, MirrorBackdrop, useCameraCapture, webcamStreamer, WidgetSettingsBridge, buildReloadWatcher, staleChunkRecovery, and AppIconImage in assist mode', async () => {
    const fetchSpy = vi.fn(() => {
      throw new Error('ESCAPE: fetch called in assist mode');
    });
    const wsSpy = vi.fn(() => {
      throw new Error('ESCAPE: WebSocket called in assist mode');
    });
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    globalThis.WebSocket = wsSpy as unknown as typeof WebSocket;

    uninstall = installAssistTransport(FAKE_TRANSPORT, FAKE_CONTEXT);

    // 1. useLightingFrames opens no WebSocket
    function LightingHarness() {
      const frame = useLightingFrames(true);
      return <div data-testid="lighting-frame">{frame.frame ? 'yes' : 'no'}</div>;
    }
    const lf = render(<LightingHarness />);
    expect(lf.getByTestId('lighting-frame').textContent).toBe('no');
    lf.unmount();

    // 2. MirrorBackdrop opens no screen-preview WebSocket
    const mb = render(<MirrorBackdrop />);
    mb.unmount();

    // 3. useCameraCapture opens no webcam stream WebSocket
    function CameraHarness() {
      useCameraCapture({
        streamSource: 'webcam',
        deviceId: '',
        fps: 15,
        mirror: false,
        fit: 'cover',
        quality: 'medium',
      } as never);
      return null;
    }
    const cam = render(<CameraHarness />);
    cam.unmount();

    // 4. createWebcamStreamer does not open a WebSocket in assist mode
    const streamer = createWebcamStreamer(
      { onPhase: () => undefined, onError: () => undefined } as never,
    );
    streamer.start();
    streamer.stop();

    // 5. WidgetSettingsBridge.patch does not call fetch
    const bridge = new WidgetSettingsBridge();
    bridge.patch({ accent: '#ff0000' } as never);

    // 6. buildReloadWatcher and staleChunkRecovery are no-ops
    initBuildReloadWatcher();
    requestBuildCheck();
    const outcome = await recoverFromStaleChunkNow('Failed to fetch dynamically imported module');
    expect(outcome).toBe('disabled');

    // 7. AppIconImage suppresses /apps-api icon URLs in assist mode
    const Icon = appIconComponent('/apps-api/installed/demo/asset/icon.png');
    const iconRender = render(<Icon size={16} />);
    const img = iconRender.container.querySelector('img');
    expect(img?.getAttribute('src') ?? '').toBe('');
    iconRender.unmount();

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(wsSpy).not.toHaveBeenCalled();
  });
});
