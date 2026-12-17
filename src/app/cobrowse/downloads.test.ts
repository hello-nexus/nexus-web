import { Blob as NodeBlob } from 'node:buffer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CbMessage } from '../../assist/shared/cobrowseCodec';
import { markRepInput, startAttribution } from './attribution';
import { sendFile, watchDownloads } from './downloads';

type FileMsg = Extract<CbMessage, { type: 'file' }>;

describe('rep-caused downloads', () => {
  let sent: FileMsg[];
  let stopAttribution: () => void;
  let stopWatch: () => void;
  let fetcher: ReturnType<typeof vi.fn>;
  const trusted = new WeakSet<Event>();

  beforeEach(() => {
    document.body.innerHTML = '';
    sent = [];
    fetcher = vi.fn(() => Promise.resolve(new Response(new NodeBlob(['hello world'], { type: 'text/plain' }) as unknown as Blob)));
    stopAttribution = startAttribution({ isTrusted: (e) => trusted.has(e) });
    stopWatch = watchDownloads({ send: (m) => sent.push(m as FileMsg), canSendBulk: () => true, fetcher: fetcher as never });
  });

  afterEach(() => {
    stopWatch();
    stopAttribution();
  });

  const anchor = () => {
    const a = document.createElement('a');
    a.href = 'blob:http://localhost:3000/abc';
    a.download = 'support-bundle.zip';
    a.addEventListener('click', (e) => e.preventDefault());
    document.body.append(a);
    return a;
  };

  it('sends a file message when the rep\'s click starts a download', async () => {
    markRepInput();
    anchor().dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ type: 'file', name: 'support-bundle.zip', mime: 'text/plain', size: 11, offset: 0 });
    expect(new TextDecoder().decode(sent[0].bytes)).toBe('hello world');
    expect(fetcher).toHaveBeenCalledWith('blob:http://localhost:3000/abc', expect.anything());
  });

  it('sends once when code clicks the anchor programmatically', async () => {
    markRepInput();
    const a = anchor();
    a.click();
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 20));
    expect(sent).toHaveLength(1);
  });

  it('sends nothing for a download the customer started', async () => {
    const a = anchor();
    a.click();
    await new Promise((r) => setTimeout(r, 20));
    expect(fetcher).not.toHaveBeenCalled();
    expect(sent).toHaveLength(0);
  });

  it('ignores links that are not downloads', async () => {
    markRepInput();
    const a = document.createElement('a');
    a.href = '/page';
    document.body.append(a);
    a.addEventListener('click', (e) => e.preventDefault());
    a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 20));
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe('sendFile', () => {
  it('splits a large file into ordered chunks that add up to the file', async () => {
    const sent: FileMsg[] = [];
    const bytes = new Uint8Array(500 * 1024).map((_, i) => i % 251);
    await sendFile(new NodeBlob([bytes], { type: 'application/zip' }) as unknown as Blob, 'a.zip', { send: (m) => sent.push(m as FileMsg), canSendBulk: () => true });
    expect(sent.length).toBeGreaterThan(1);
    expect(new Set(sent.map((m) => m.id)).size).toBe(1);
    expect(sent.map((m) => m.offset)).toEqual([...sent.map((m) => m.offset)].sort((a, b) => a - b));
    const joined = new Uint8Array(sent.reduce((n, m) => n + m.bytes.length, 0));
    let at = 0;
    for (const m of sent) { joined.set(m.bytes, at); at += m.bytes.length; }
    expect(Buffer.from(joined).equals(Buffer.from(bytes))).toBe(true);
    expect(sent.every((m) => m.size === bytes.length)).toBe(true);
  });

  it('stops a transfer that is waiting on a backed-up socket once the session ends', async () => {
    const sent: FileMsg[] = [];
    let ended = false;
    const done = sendFile(new NodeBlob(['x']) as unknown as Blob, 'a.txt', { send: (m) => sent.push(m as FileMsg), canSendBulk: () => false, aborted: () => ended });
    await new Promise((r) => setTimeout(r, 60));
    ended = true;
    await expect(done).resolves.toBeUndefined();
    expect(sent).toHaveLength(0);
  });

  it('waits while the socket is backed up', async () => {
    const sent: FileMsg[] = [];
    let ready = false;
    const done = sendFile(new NodeBlob(['x']) as unknown as Blob, 'a.txt', { send: (m) => sent.push(m as FileMsg), canSendBulk: () => ready });
    await new Promise((r) => setTimeout(r, 60));
    expect(sent).toHaveLength(0);
    ready = true;
    await done;
    expect(sent).toHaveLength(1);
  });
});
