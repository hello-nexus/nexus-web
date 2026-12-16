// @vitest-environment jsdom
import { useEffect, useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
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

async function flushMicrotasks(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await new Promise(resolve => setTimeout(resolve, 0));
  });
}

describe('Assist-mode escape sink guards (Section 4)', () => {
  let uninstall: (() => void) | null = null;
  let injectedScript: HTMLScriptElement | null = null;
  const origFetch = globalThis.fetch;
  const origWebSocket = globalThis.WebSocket;

  afterEach(() => {
    uninstall?.();
    uninstall = null;
    injectedScript?.remove();
    injectedScript = null;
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

    // Seed a module script tag so buildReloadWatcher.readOwnAsset() finds a
    // current bundle and would fetch '/' if its assist-mode guard were removed.
    injectedScript = document.createElement('script');
    injectedScript.type = 'module';
    injectedScript.src = '/assets/index-deadbeef.js';
    document.head.appendChild(injectedScript);

    uninstall = installAssistTransport(FAKE_TRANSPORT, FAKE_CONTEXT);

    // 1. useLightingFrames opens no WebSocket
    function LightingHarness() {
      const frame = useLightingFrames(true);
      return <div data-testid="lighting-frame">{frame.frame ? 'yes' : 'no'}</div>;
    }
    const lf = render(<LightingHarness />);
    await flushMicrotasks();
    expect(lf.getByTestId('lighting-frame').textContent).toBe('no');
    lf.unmount();

    // 2. MirrorBackdrop opens no screen-preview WebSocket (flush async mount)
    const mb = render(<MirrorBackdrop />);
    await flushMicrotasks();
    mb.unmount();

    // 3. useCameraCapture.start() opens no webcam stream WebSocket or /webcam/start fetch
    function CameraHarness() {
      const api = useCameraCapture({
        streamSource: 'webcam',
        deviceId: '',
        fps: 15,
        mirror: false,
        fit: 'cover',
        quality: 'medium',
      } as never);
      const startedRef = useRef(false);
      useEffect(() => {
        if (startedRef.current) return;
        startedRef.current = true;
        api.start();
      }, [api]);
      return null;
    }
    const cam = render(<CameraHarness />);
    await flushMicrotasks();
    cam.unmount();

    // 4. createWebcamStreamer.start() awaits and opens no WebSocket in assist mode
    const streamer = createWebcamStreamer(
      { onPhase: () => undefined, onError: () => undefined } as never,
    );
    await streamer.start(640, 480, 'h264');
    streamer.stop();

    // 5. WidgetSettingsBridge.patch awaits and does not call fetch
    const bridge = new WidgetSettingsBridge();
    await bridge.patch({ set: { accent: '#ff0000' } });

    // 6. buildReloadWatcher and staleChunkRecovery are no-ops
    initBuildReloadWatcher();
    requestBuildCheck();
    await flushMicrotasks();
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
