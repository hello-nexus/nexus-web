import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import {
  installAssistTransport,
  type AssistContextLike,
  type AssistTransportLike,
} from '../../api/assistTransport';
import { MultiplexContext, useMultiplexConnection, useTopicCallback } from '../../hooks/useMultiplexSocket';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function createLiveTransport() {
  const sentFrames: string[] = [];
  const listeners = new Set<(plaintext: Uint8Array<ArrayBuffer>) => void>();

  const transport: AssistTransportLike = {
    sessionId: '44444444-4444-4444-8444-444444444444',
    brandId: 'ibuypower',
    brandName: 'iBUYPOWER',
    webCommit: 'd'.repeat(40),
    bundleIntegrityDigest: 'sha384-live',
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
    sendLiveFrame: async (plaintext) => {
      sentFrames.push(decoder.decode(plaintext));
    },
    onLiveMessage: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    onGrantStateChange: () => () => undefined,
    endSession: async () => undefined,
  };

  const emit = (payload: unknown) => {
    const raw = encoder.encode(JSON.stringify(payload));
    const buf = new Uint8Array(new ArrayBuffer(raw.byteLength));
    buf.set(raw);
    for (const l of listeners) l(buf);
  };

  return { transport, sentFrames, emit, listeners };
}

const FAKE_CONTEXT: AssistContextLike = {
  sessionId: '44444444-4444-4444-8444-444444444444',
  brandId: 'ibuypower',
  brandName: 'iBUYPOWER',
  reportedManufacturer: 'iBUYPOWER',
  reportedModel: 'Y70',
  proofLevel: 1,
  webCommit: 'd'.repeat(40),
  serviceVersion: '2.4.0',
};

function LiveHarness({ onAllowed, onDenied }: { onAllowed: (d: unknown) => void; onDenied: (d: unknown) => void }) {
  const multiplex = useMultiplexConnection(true);
  return (
    <MultiplexContext.Provider value={multiplex}>
      <Subscriber topic="summary" onData={onAllowed} />
      <Subscriber topic="cooling-curves" onData={onAllowed} />
      <Subscriber topic="monitoring" onData={onDenied} />
      <Subscriber topic="panel/phone/presence" onData={onDenied} />
    </MultiplexContext.Provider>
  );
}

function Subscriber({ topic, onData }: { topic: string; onData: (d: unknown) => void }) {
  useTopicCallback(topic, true, onData);
  useEffect(() => undefined, [topic]);
  return null;
}

describe('AssistLiveMultiplexAdapter', () => {
  let uninstall: (() => void) | null = null;
  const origWebSocket = globalThis.WebSocket;

  afterEach(() => {
    uninstall?.();
    uninstall = null;
    globalThis.WebSocket = origWebSocket;
  });

  it('routes allowed sub/unsub via transport.sendLiveFrame, drops Never topics, and dispatches incoming frames', async () => {
    const wsSpy = vi.fn(() => {
      throw new Error('ESCAPE: global WebSocket must not be opened in assist mode');
    });
    globalThis.WebSocket = wsSpy as unknown as typeof WebSocket;

    const { transport, sentFrames, emit, listeners } = createLiveTransport();
    uninstall = installAssistTransport(transport, FAKE_CONTEXT);

    const onAllowed = vi.fn();
    const onDenied = vi.fn();
    const view = render(<LiveHarness onAllowed={onAllowed} onDenied={onDenied} />);

    await waitFor(() => {
      expect(sentFrames.some((f) => f.includes('"summary"'))).toBe(true);
      expect(sentFrames.some((f) => f.includes('"cooling-curves"'))).toBe(true);
    });

    // Never topics must never be sent over sendLiveFrame
    expect(sentFrames.some((f) => f.includes('"monitoring"'))).toBe(false);
    expect(sentFrames.some((f) => f.includes('panel/phone/presence'))).toBe(false);
    expect(wsSpy).not.toHaveBeenCalled();

    // Incoming live frame on allowed topic dispatches to subscriber
    act(() => {
      emit({ t: 'summary', d: { cpuTemp: 48 } });
    });
    await waitFor(() => {
      expect(onAllowed).toHaveBeenCalledWith({ cpuTemp: 48 });
    });
    expect(onDenied).not.toHaveBeenCalled();

    // Unmount cleans up live listener
    view.unmount();
    expect(listeners.size).toBe(0);
  });
});
