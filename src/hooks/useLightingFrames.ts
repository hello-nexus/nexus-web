import { useEffect, useState } from 'react';
import { lightingOutputUrl } from '../api/lighting';
import { getAssistTransport, isAssistMode } from '../api/assistTransport';
import { publishLedFrame, clearLedFrame } from '../lib/ledFrameStore';

export interface LightingFrameState {
  connected: boolean;
  /** At least one frame carrying canvas pixels arrived on this connection. */
  live: boolean;
}

const EMPTY: LightingFrameState = { connected: false, live: false };

/** Keeps the lighting output socket open; frames go to ledFrameStore, not React state. */
export function useLightingFrames(enabled = true): LightingFrameState {
  const [state, setState] = useState<LightingFrameState>(EMPTY);

  useEffect(() => {
    if (!enabled) { setState(EMPTY); clearLedFrame(); return undefined; }
    if (isAssistMode()) return subscribeAssistLighting(setState);
    let cancelled = false;
    let socket: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let live = false;

    const connect = async () => {
      const url = await lightingOutputUrl();
      socket = new WebSocket(url);
      socket.binaryType = 'arraybuffer';
      socket.onopen = () => { if (!cancelled) setState(p => (p.connected ? p : { ...p, connected: true })); };
      socket.onmessage = (event) => {
        if (!(event.data instanceof ArrayBuffer)) return;
        const parsed = parseFrame(new Uint8Array(event.data));
        publishLedFrame(parsed.canvasPixels, parsed.canvasW, parsed.canvasH, parsed.devices, parsed.plain);
        const nowLive = !!parsed.canvasPixels && parsed.canvasW > 0;
        if (nowLive !== live && !cancelled) {
          live = nowLive;
          setState({ connected: true, live });
        }
      };
      socket.onclose = () => { if (!cancelled) { live = false; setState(EMPTY); clearLedFrame(); reconnectTimer = setTimeout(connect, 2000); } };
      socket.onerror = () => { try { socket?.close(); } catch { /* socket already closed/torn down */ } };
    };

    connect();
    // clearLedFrame here as well as in onclose: cancelled short-circuits that
    // handler, so without this the last frame stays in the module-scope store
    // and every card that subscribes afterwards paints it, frozen, forever.
    return () => { cancelled = true; try { socket?.close(); } catch { /* socket already closed/torn down */ } if (reconnectTimer !== null) clearTimeout(reconnectTimer); clearLedFrame(); };
  }, [enabled]);

  return state;
}

let assistLightingUsers = 0;

/** Remote Assist: the customer's service streams lighting frames on the session's live leg while asked to. */
function subscribeAssistLighting(setState: (s: LightingFrameState) => void): () => void {
  const transport = getAssistTransport();
  if (!transport) { setState(EMPTY); clearLedFrame(); return () => {}; }
  let live = false;
  setState({ connected: true, live: false });
  const unsub = transport.onLiveMessage((bytes) => {
    if (bytes[0] !== 0x02 && bytes[0] !== 0x03) return;
    const parsed = parseFrame(bytes);
    publishLedFrame(parsed.canvasPixels, parsed.canvasW, parsed.canvasH, parsed.devices, parsed.plain);
    const nowLive = !!parsed.canvasPixels && parsed.canvasW > 0;
    if (nowLive !== live) { live = nowLive; setState({ connected: true, live }); }
  });
  if (assistLightingUsers++ === 0) void transport.sendUiFrame({ t: 'lighting', on: true }).catch(() => {});
  return () => {
    unsub();
    if (--assistLightingUsers === 0) void transport.sendUiFrame({ t: 'lighting', on: false }).catch(() => {});
    clearLedFrame();
  };
}

export interface ParsedLightingFrame {
  canvasPixels: Uint8Array | null;
  canvasW: number;
  canvasH: number;
  devices: ReadonlyMap<number, Uint8Array>;
  /** Trailer sections: what each device shows, minus brightness. Empty when the service sent none. */
  plain: ReadonlyMap<number, Uint8Array>;
}

const NO_DEVICES: ReadonlyMap<number, Uint8Array> = new Map();

/** Splits a v3 frame (canvas pixels, a device count and per-device LED
 *  sections, then the same layout again as the plain trailer) into zero-copy
 *  views. v2 frames carry neither canvas nor devices. */
export function parseFrame(bytes: Uint8Array): ParsedLightingFrame {
  if (bytes.length >= 5 && bytes[0] === 0x03) {
    const canvasW = bytes[1] | (bytes[2] << 8);
    const canvasH = bytes[3] | (bytes[4] << 8);
    const canvasEnd = 5 + canvasW * canvasH * 3;
    // subarray is a zero-copy view over the WS ArrayBuffer (which is already a
    // fresh allocation per message). slice() would copy the whole canvas per
    // frame on top of that; consumers only read the pixels, never mutate.
    const canvasPixels = bytes.subarray(5, canvasEnd);
    const driven = parseDevices(bytes, canvasEnd);
    return { canvasPixels, canvasW, canvasH, devices: driven.sections, plain: parseDevices(bytes, driven.end).sections };
  }
  return { canvasPixels: null, canvasW: 0, canvasH: 0, devices: NO_DEVICES, plain: NO_DEVICES };
}

function parseDevices(bytes: Uint8Array, start: number): { sections: ReadonlyMap<number, Uint8Array>; end: number } {
  if (start >= bytes.length) return { sections: NO_DEVICES, end: start };
  const count = bytes[start];
  if (count === 0) return { sections: NO_DEVICES, end: start + 1 };
  const devices = new Map<number, Uint8Array>();
  let at = start + 1;
  for (let i = 0; i < count; i++) {
    // Index byte, then the LED count, little endian.
    if (at + 3 > bytes.length) return { sections: devices, end: bytes.length };
    const index = bytes[at];
    const ledBytes = (bytes[at + 1] | (bytes[at + 2] << 8)) * 3;
    at += 3;
    if (at + ledBytes > bytes.length) return { sections: devices, end: bytes.length };
    devices.set(index, bytes.subarray(at, at + ledBytes));
    at += ledBytes;
  }
  return { sections: devices, end: at };
}
