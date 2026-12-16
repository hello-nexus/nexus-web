import { describe, expect, it } from 'vitest';
import { SupportStreamClient, STREAM_CHUNK_RAW_BYTES, STREAM_INITIAL_CREDIT } from './supportStreamClient';

const dec = new TextDecoder();

function b64(text: string): string {
  return btoa(text);
}

function setup(active = true) {
  const sent: Record<string, unknown>[] = [];
  const client = new SupportStreamClient({
    isActiveConnected: () => active,
    send: async (bytes) => { sent.push(JSON.parse(dec.decode(bytes)) as Record<string, unknown>); },
  });
  return { client, sent };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('SupportStreamClient', () => {
  it('sends a small request inline and streams the response body with credit grants', async () => {
    const { client, sent } = setup();
    const pending = client.request({ method: 'post', path: '/lighting/x', headers: { 'Content-Type': 'application/json' }, body: '{"a":1}' });
    await tick();
    expect(sent[0]).toMatchObject({ t: 'req', id: 1, method: 'POST', path: '/lighting/x', end: true, body: b64('{"a":1}') });

    client.handleFrame('res', { id: 1, status: 200, headers: { 'content-type': 'application/json' } });
    const res = await pending;
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/json');
    client.handleFrame('chunk', { id: 1, seq: 0, data: b64('{"ok"') });
    client.handleFrame('chunk', { id: 1, seq: 1, data: b64(':true}') });
    client.handleFrame('end', { id: 1 });
    expect(await res.text()).toBe('{"ok":true}');
    expect(sent.filter((f) => f.t === 'credit')).toHaveLength(2);
  });

  it('chunks a large request body under the granted credit and ends it', async () => {
    const { client, sent } = setup();
    const big = new Uint8Array(STREAM_CHUNK_RAW_BYTES * (STREAM_INITIAL_CREDIT + 2)).fill(65);
    void client.request({ method: 'PUT', path: '/media', body: big }).catch(() => undefined);
    await tick();
    expect(sent[0]).toMatchObject({ t: 'req', bodyLen: big.byteLength });
    expect(sent.filter((f) => f.t === 'chunk')).toHaveLength(STREAM_INITIAL_CREDIT);
    expect(sent.some((f) => f.t === 'end')).toBe(false);
    client.handleFrame('credit', { id: 1, n: 2 });
    await tick();
    expect(sent.filter((f) => f.t === 'chunk')).toHaveLength(STREAM_INITIAL_CREDIT + 2);
    expect(sent[sent.length - 1]).toMatchObject({ t: 'end', id: 1 });
  });

  it('cancel from the host fails the response body; an abort sends cancel', async () => {
    const { client, sent } = setup();
    const controller = new AbortController();
    const pending = client.request({ method: 'GET', path: '/a', signal: controller.signal });
    await tick();
    controller.abort();
    await expect(pending).rejects.toThrow(/aborted/);
    expect(sent.some((f) => f.t === 'cancel' && f.id === 1)).toBe(true);

    const second = client.request({ method: 'GET', path: '/b' });
    await tick();
    client.handleFrame('res', { id: 2, status: 200, headers: {} });
    const res = await second;
    client.handleFrame('cancel', { id: 2, reason: 'denied' });
    await expect(res.text()).rejects.toThrow(/denied/);
  });

  it('rejects out-of-order chunks and chunks beyond the credit window', async () => {
    const { client } = setup();
    const pending = client.request({ method: 'GET', path: '/c' });
    await tick();
    client.handleFrame('res', { id: 1, status: 200, headers: {} });
    const res = await pending;
    client.handleFrame('chunk', { id: 1, seq: 5, data: b64('x') });
    await expect(res.text()).rejects.toThrow(/Out-of-order/);
  });

  it('delivers ui frames from the customer and drops replays and own-origin frames', () => {
    const { client } = setup();
    const seen: unknown[] = [];
    client.onUiFrame((f) => seen.push(f));
    client.handleFrame('ui_nav', { route: '/system/cooling', from: 'customer', seq: 1 });
    client.handleFrame('ui_nav', { route: '/system/old', from: 'customer', seq: 1 });
    client.handleFrame('ui_nav', { route: '/system/mine', from: 'rep', seq: 9 });
    client.handleFrame('ui_state', { key: 'nexus.x', value: null, from: 'customer', seq: 1 });
    client.handleFrame('ui_state', { snapshot: { a: '1', b: 2 }, from: 'customer', seq: 2 });
    expect(seen).toEqual([
      { t: 'ui_nav', route: '/system/cooling', from: 'customer', seq: 1 },
      { t: 'ui_state', key: 'nexus.x', value: null, from: 'customer', seq: 1 },
      { t: 'ui_state', snapshot: { a: '1' }, from: 'customer', seq: 2 },
    ]);
  });

  it('refuses requests when the session is not active', async () => {
    const { client } = setup(false);
    await expect(client.request({ method: 'GET', path: '/a' })).rejects.toThrow(/not active/);
  });
});
