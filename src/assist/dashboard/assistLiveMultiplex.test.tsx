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
    request: async () => new Response('{}'),
    sendLiveFrame: async (plaintext) => {
      sentFrames.push(decoder.decode(plaintext));
    },
    onLiveMessage: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    sendUiFrame: async () => undefined,
    onUiFrame: () => () => undefined,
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

function LiveHarness({ onSummary, onMonitoring }: { onSummary: (d: unknown) => void; onMonitoring: (d: unknown) => void }) {
  const multiplex = useMultiplexConnection(true);
  return (
    <MultiplexContext.Provider value={multiplex}>
      <Subscriber topic="summary" onData={onSummary} />
      <Subscriber topic="monitoring" onData={onMonitoring} />
      <Subscriber topic="panel/phone/presence" onData={onMonitoring} />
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

  it('routes every topic sub/unsub via transport.sendLiveFrame and dispatches incoming frames', async () => {
    const wsSpy = vi.fn(() => {
      throw new Error('ESCAPE: global WebSocket must not be opened in assist mode');
    });
    globalThis.WebSocket = wsSpy as unknown as typeof WebSocket;

    const { transport, sentFrames, emit, listeners } = createLiveTransport();
    uninstall = installAssistTransport(transport, FAKE_CONTEXT);

    const onSummary = vi.fn();
    const onMonitoring = vi.fn();
    const view = render(<LiveHarness onSummary={onSummary} onMonitoring={onMonitoring} />);

    await waitFor(() => {
      expect(sentFrames.some((f) => f.includes('"summary"'))).toBe(true);
      expect(sentFrames.some((f) => f.includes('"monitoring"'))).toBe(true);
      expect(sentFrames.some((f) => f.includes('panel/phone/presence'))).toBe(true);
    });
    expect(wsSpy).not.toHaveBeenCalled();

    act(() => {
      emit({ t: 'summary', d: { cpuTemp: 48 } });
      emit({ t: 'monitoring', d: { fan: 1 } });
    });
    await waitFor(() => {
      expect(onSummary).toHaveBeenCalledWith({ cpuTemp: 48 });
      expect(onMonitoring).toHaveBeenCalledWith({ fan: 1 });
    });

    // Unmount cleans up live listener
    view.unmount();
    expect(listeners.size).toBe(0);
  });
});
