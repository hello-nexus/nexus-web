// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  AEAD_NONCE_BYTES,
  AEAD_OVERHEAD_BYTES,
  AssistAeadChannel,
  AssistDir,
  AssistLeg,
  MAX_APP_BYTES_PER_KEY,
  MAX_APP_FRAMES_PER_KEY,
  MAX_BYTES_PER_KEY,
  MAX_FRAME_BYTES,
  MAX_FRAME_PLAINTEXT_BYTES,
  MAX_FRAMES_PER_KEY,
  ascii,
  buildAeadAad,
  buildAeadNonce,
  bytesToHex,
} from './index.ts';

async function makeAesKey(seed: number): Promise<CryptoKey> {
  const raw = new Uint8Array(32).fill(seed);
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

async function makeChannelPair(opts?: {
  sessionId?: string;
  leg?: AssistLeg;
  epoch?: number;
}) {
  const sessionId = opts?.sessionId ?? '550e8400-e29b-41d4-a716-446655440000';
  const leg = opts?.leg ?? AssistLeg.REST;
  const epoch = opts?.epoch ?? 0;
  const c2hKey = await makeAesKey(0x11);
  const h2cKey = await makeAesKey(0x22);

  const client = new AssistAeadChannel({
    sessionId,
    leg,
    epoch,
    sendDir: AssistDir.CLIENT_TO_HOST,
    recvDir: AssistDir.HOST_TO_CLIENT,
    sendKey: c2hKey,
    recvKey: h2cKey,
  });
  const host = new AssistAeadChannel({
    sessionId,
    leg,
    epoch,
    sendDir: AssistDir.HOST_TO_CLIENT,
    recvDir: AssistDir.CLIENT_TO_HOST,
    sendKey: h2cKey,
    recvKey: c2hKey,
  });
  return { client, host, c2hKey, h2cKey, sessionId, leg, epoch };
}

describe('AssistAeadChannel (Spec Section 3.8)', () => {
  it('seals and opens across both legs, both directions, and epochs 0 and 1', async () => {
    for (const leg of [AssistLeg.REST, AssistLeg.LIVE] as const) {
      for (const epoch of [0, 1]) {
        const { client, host } = await makeChannelPair({ leg, epoch });

        // Empty plaintext (0 bytes -> 28-byte frame)
        const emptyFrame = await client.seal(new Uint8Array(0));
        expect(emptyFrame.length).toBe(AEAD_OVERHEAD_BYTES);
        expect(emptyFrame[0]).toBe(AssistDir.CLIENT_TO_HOST);
        expect(bytesToHex(emptyFrame.subarray(0, AEAD_NONCE_BYTES))).toBe('020000000000000000000000');
        expect((await host.open(emptyFrame)).length).toBe(0);

        // Host -> Client
        const reply = ascii(`leg=${leg},epoch=${epoch}`);
        const replyFrame = await host.seal(reply);
        expect(replyFrame[0]).toBe(AssistDir.HOST_TO_CLIENT);
        expect(bytesToHex(await client.open(replyFrame))).toBe(bytesToHex(reply));

        // Second frame increments counter to 1
        const frame1 = await client.seal(ascii('msg-1'));
        expect(bytesToHex(frame1.subarray(0, AEAD_NONCE_BYTES))).toBe('020000000000000001000000');
        expect(bytesToHex(await host.open(frame1))).toBe(bytesToHex(ascii('msg-1')));
      }
    }
  });

  it('matches exact wire layout (nonce || ciphertext || tag) and AAD bytes independently', async () => {
    const { client, c2hKey, sessionId, leg, epoch } = await makeChannelPair({ leg: AssistLeg.REST, epoch: 0 });
    const pt = ascii('hello-assist-v3');
    const frame = await client.seal(pt);

    const expectedNonce = buildAeadNonce(AssistDir.CLIENT_TO_HOST, 0);
    const expectedAad = buildAeadAad(sessionId, leg, AssistDir.CLIENT_TO_HOST, epoch);
    expect(bytesToHex(frame.subarray(0, 12))).toBe(bytesToHex(expectedNonce));

    const decrypted = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: expectedNonce, additionalData: expectedAad, tagLength: 128 },
        c2hKey,
        frame.subarray(12),
      ),
    );
    expect(bytesToHex(decrypted)).toBe(bytesToHex(pt));
  });

  it('enforces exact max frame plaintext boundary (262,116 succeeds; 262,117 rejected)', async () => {
    const { client, host } = await makeChannelPair();
    const maxPt = new Uint8Array(MAX_FRAME_PLAINTEXT_BYTES);
    maxPt[0] = 0xaa;
    maxPt[maxPt.length - 1] = 0x55;
    const frame = await client.seal(maxPt);
    expect(frame.length).toBe(MAX_FRAME_BYTES);
    const opened = await host.open(frame);
    expect(opened.length).toBe(MAX_FRAME_PLAINTEXT_BYTES);
    expect(opened[0]).toBe(0xaa);
    expect(opened[opened.length - 1]).toBe(0x55);

    await expect(client.seal(new Uint8Array(MAX_FRAME_PLAINTEXT_BYTES + 1))).rejects.toMatchObject({
      code: 'AEAD_FRAME_INVALID',
    });
    expect(client.isFrozen).toBe(true);
  });

  it('serializes concurrent seal() and open() calls strictly in order 0..19', async () => {
    const { client, host } = await makeChannelPair();
    const messages = Array.from({ length: 20 }, (_, i) => ascii(`frame-${i}`));
    const frames = await Promise.all(messages.map((m) => client.seal(m)));
    for (let i = 0; i < frames.length; i++) {
      expect(frames[i][8]).toBe(i);
    }
    const opened = await Promise.all(frames.map((f) => host.open(f)));
    for (let i = 0; i < opened.length; i++) {
      expect(bytesToHex(opened[i])).toBe(bytesToHex(messages[i]));
    }
    expect(client.nextSendCounter).toBe(20);
    expect(host.expectedRecvCounter).toBe(20);
  });

  it('rejects wrong leg, dir, epoch, sessionId, tampered tag, bad size, non-zero nonce bytes, replay, and skip, freezing fail-closed', async () => {
    // Wrong leg
    {
      const { client } = await makeChannelPair({ leg: AssistLeg.REST });
      const { host: liveHost } = await makeChannelPair({ leg: AssistLeg.LIVE });
      const f = await client.seal(ascii('x'));
      await expect(liveHost.open(f)).rejects.toMatchObject({ code: 'AEAD_AUTH_FAILED' });
      expect(liveHost.isFrozen).toBe(true);
      await expect(liveHost.open(f)).rejects.toMatchObject({ code: 'AEAD_FROZEN' });
    }

    // Wrong epoch
    {
      const { client } = await makeChannelPair({ epoch: 0 });
      const { host: epoch1Host } = await makeChannelPair({ epoch: 1 });
      const f = await client.seal(ascii('x'));
      await expect(epoch1Host.open(f)).rejects.toMatchObject({ code: 'AEAD_AUTH_FAILED' });
      expect(epoch1Host.isFrozen).toBe(true);
    }

    // Wrong sessionId
    {
      const { client } = await makeChannelPair({ sessionId: 'sess-a' });
      const { host: otherHost } = await makeChannelPair({ sessionId: 'sess-b' });
      const f = await client.seal(ascii('x'));
      await expect(otherHost.open(f)).rejects.toMatchObject({ code: 'AEAD_AUTH_FAILED' });
      expect(otherHost.isFrozen).toBe(true);
    }

    // Wrong direction byte
    {
      const { client, host } = await makeChannelPair();
      const f = await client.seal(ascii('x'));
      f[0] = AssistDir.HOST_TO_CLIENT;
      await expect(host.open(f)).rejects.toMatchObject({ code: 'AEAD_FRAME_INVALID' });
      expect(host.isFrozen).toBe(true);
    }

    // Non-zero nonce[1..5] (high counter bytes)
    for (let idx = 1; idx <= 5; idx++) {
      const { client, host } = await makeChannelPair();
      const f = await client.seal(ascii('x'));
      f[idx] = 0x01;
      await expect(host.open(f), `nonce[${idx}]`).rejects.toMatchObject({ code: 'AEAD_FRAME_INVALID' });
      expect(host.isFrozen).toBe(true);
    }

    // Non-zero nonce[9..11] (reserved trailing bytes)
    for (let idx = 9; idx <= 11; idx++) {
      const { client, host } = await makeChannelPair();
      const f = await client.seal(ascii('x'));
      f[idx] = 0x01;
      await expect(host.open(f), `nonce[${idx}]`).rejects.toMatchObject({ code: 'AEAD_FRAME_INVALID' });
      expect(host.isFrozen).toBe(true);
    }

    // Frame too short / too long
    {
      const { host } = await makeChannelPair();
      await expect(host.open(new Uint8Array(AEAD_OVERHEAD_BYTES - 1))).rejects.toMatchObject({ code: 'AEAD_FRAME_INVALID' });
      expect(host.isFrozen).toBe(true);
    }
    {
      const { host } = await makeChannelPair();
      await expect(host.open(new Uint8Array(MAX_FRAME_BYTES + 1))).rejects.toMatchObject({ code: 'AEAD_FRAME_INVALID' });
      expect(host.isFrozen).toBe(true);
    }

    // Replayed counter
    {
      const { client, host } = await makeChannelPair();
      const f0 = await client.seal(ascii('zero'));
      await host.open(f0);
      await expect(host.open(f0)).rejects.toMatchObject({ code: 'AEAD_COUNTER_MISMATCH' });
      expect(host.isFrozen).toBe(true);
    }

    // Skipped counter (drop frame 0, deliver frame 1)
    {
      const { client, host } = await makeChannelPair();
      await client.seal(ascii('zero'));
      const f1 = await client.seal(ascii('one'));
      await expect(host.open(f1)).rejects.toMatchObject({ code: 'AEAD_COUNTER_MISMATCH' });
      expect(host.isFrozen).toBe(true);
    }

    // Tampered tag
    {
      const { client, host } = await makeChannelPair();
      const f0 = await client.seal(ascii('zero'));
      f0[f0.length - 1] ^= 0xff;
      await expect(host.open(f0)).rejects.toMatchObject({ code: 'AEAD_AUTH_FAILED' });
      expect(host.isFrozen).toBe(true);
    }

    // Same sendDir and recvDir rejected
    {
      const k = await makeAesKey(0x33);
      expect(
        () =>
          new AssistAeadChannel({
            sessionId: 's',
            leg: AssistLeg.REST,
            epoch: 0,
            sendDir: AssistDir.CLIENT_TO_HOST,
            recvDir: AssistDir.CLIENT_TO_HOST,
            sendKey: k,
            recvKey: k,
          }),
      ).toThrow();
    }
  });

  it('enforces per-key frame and byte caps with REST rekey headroom', async () => {
    // Test frame cap headroom on REST vs LIVE using internal counter field access
    const { client: restClient } = await makeChannelPair({ leg: AssistLeg.REST });
    (restClient as unknown as { sendCounter: number }).sendCounter = MAX_APP_FRAMES_PER_KEY;
    expect(restClient.needsRekey).toBe(true);

    // Normal app frame rejected at MAX_APP_FRAMES_PER_KEY
    const { client: restClient2 } = await makeChannelPair({ leg: AssistLeg.REST });
    (restClient2 as unknown as { sendCounter: number }).sendCounter = MAX_APP_FRAMES_PER_KEY;
    await expect(restClient2.seal(ascii('app'))).rejects.toMatchObject({ code: 'AEAD_LIMIT_EXCEEDED' });
    expect(restClient2.isFrozen).toBe(true);

    // Rekey control frame succeeds on REST using the reserved 1-frame headroom
    const rekeyFrame = await restClient.seal(ascii('{"t":"rekey_required","reason":"key_limit"}'), {
      isRekeyControl: true,
    });
    expect(rekeyFrame.length).toBeGreaterThan(AEAD_OVERHEAD_BYTES);
    expect(restClient.nextSendCounter).toBe(MAX_FRAMES_PER_KEY);

    // One more rekey control frame exceeds MAX_FRAMES_PER_KEY and freezes
    await expect(
      restClient.seal(ascii('extra'), { isRekeyControl: true }),
    ).rejects.toMatchObject({ code: 'AEAD_LIMIT_EXCEEDED' });
    expect(restClient.isFrozen).toBe(true);

    // LIVE leg does NOT get rekey headroom
    const { client: liveClient } = await makeChannelPair({ leg: AssistLeg.LIVE });
    (liveClient as unknown as { sendCounter: number }).sendCounter = MAX_APP_FRAMES_PER_KEY;
    await expect(
      liveClient.seal(ascii('rekey'), { isRekeyControl: true }),
    ).rejects.toMatchObject({ code: 'AEAD_LIMIT_EXCEEDED' });

    // Byte cap headroom on REST (256 bytes reserved)
    const { client: byteClient } = await makeChannelPair({ leg: AssistLeg.REST });
    (byteClient as unknown as { bytesSent: number }).bytesSent = MAX_APP_BYTES_PER_KEY;
    expect(byteClient.needsRekey).toBe(true);
    const rekeyByteFrame = await byteClient.seal(new Uint8Array(64), { isRekeyControl: true });
    expect(rekeyByteFrame.length).toBe(AEAD_OVERHEAD_BYTES + 64);

    // Prospective receive byte cap overflow
    const { client: sender, host: receiver } = await makeChannelPair({ leg: AssistLeg.REST });
    (receiver as unknown as { bytesReceived: number }).bytesReceived = MAX_BYTES_PER_KEY - 4;
    const f5 = await sender.seal(new Uint8Array(5));
    await expect(receiver.open(f5)).rejects.toMatchObject({ code: 'AEAD_LIMIT_EXCEEDED' });
    expect(receiver.isFrozen).toBe(true);
  });

  it('re-checks freeze state after await during in-flight seal() and open()', async () => {
    // Freeze from inside subtle.encrypt so the post-await re-check in seal() is exercised
    {
      const { client } = await makeChannelPair();
      const origEncrypt = crypto.subtle.encrypt.bind(crypto.subtle);
      const encryptSpy = vi
        .spyOn(crypto.subtle, 'encrypt')
        .mockImplementationOnce(async (algorithm, key, data) => {
          const result = await origEncrypt(algorithm, key, data);
          client.freeze();
          return result;
        });
      try {
        await expect(client.seal(ascii('in-flight-seal'))).rejects.toMatchObject({
          code: 'AEAD_FROZEN',
          message: 'AEAD channel frozen during seal',
        });
        expect(encryptSpy).toHaveBeenCalledTimes(1);
        expect(client.isFrozen).toBe(true);
        expect(client.nextSendCounter).toBe(0);
        expect(client.totalBytesSent).toBe(0);
      } finally {
        encryptSpy.mockRestore();
      }
    }

    // Freeze from inside subtle.decrypt so the post-await re-check in open() is exercised
    {
      const { client, host } = await makeChannelPair();
      const frame = await client.seal(ascii('in-flight-open'));
      const origDecrypt = crypto.subtle.decrypt.bind(crypto.subtle);
      const decryptSpy = vi
        .spyOn(crypto.subtle, 'decrypt')
        .mockImplementationOnce(async (algorithm, key, data) => {
          const result = await origDecrypt(algorithm, key, data);
          host.freeze();
          return result;
        });
      try {
        await expect(host.open(frame)).rejects.toMatchObject({
          code: 'AEAD_FROZEN',
          message: 'AEAD channel frozen during open',
        });
        expect(decryptSpy).toHaveBeenCalledTimes(1);
        expect(host.isFrozen).toBe(true);
        expect(host.expectedRecvCounter).toBe(0);
        expect(host.totalBytesReceived).toBe(0);
      } finally {
        decryptSpy.mockRestore();
      }
    }
  });
});
