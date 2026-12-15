// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  AssistAeadChannel,
  AssistDir,
  AssistLeg,
  ascii,
  buildChannelId,
  buildClientInitSigMessage,
  buildConsoleSigMessage,
  buildDeviceSigMessage,
  buildInitiatorAd,
  buildResponderAd,
  buildServerCPaceSigMessage,
  bytesToHex,
  computeInitTranscriptHash,
  computeKeyConfirmationA,
  computeKeyConfirmationB,
  computeResumptionInitMac,
  computeResumptionKeyConfirmationA,
  computeResumptionKeyConfirmationB,
  computeResumptionTranscriptHash,
  computeTabCode,
  computeTranscriptHash,
  concatBytes,
  deriveInitialSessionKeys,
  hexToBytes,
  startResumptionEphemeral,
  verifyKeyConfirmationA,
  verifyKeyConfirmationB,
  verifyResumptionInitMac,
  verifyResumptionKeyConfirmationA,
  verifyResumptionKeyConfirmationB,
  x25519ScalarMultVfy,
} from './index.ts';
import {
  deriveResumptionSessionKeysFromDh,
  importX25519PrivateKeyForTest,
  startDeterministicCPaceForTest,
} from './testing.ts';

// Independent RFC 5869 HKDF-SHA256 + 32-byte HMAC-SHA256 reference using raw
// deriveBits(256) so we verify explicit 256-bit HMAC key length interop with .NET.
async function refHkdfDerive32(
  ikmBytes: Uint8Array<ArrayBuffer>,
  salt: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  const baseKey = await crypto.subtle.importKey('raw', ikmBytes, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info },
    baseKey,
    256,
  );
  return new Uint8Array(bits);
}

async function refHmacSha256(
  keyBytes: Uint8Array<ArrayBuffer>,
  msg: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, msg));
}

describe('Nexus Assist v3 transcript, key schedule, and resumption', () => {
  const sessionId = '550e8400-e29b-41d4-a716-446655440000';
  const brandId = 'ibuypower';
  const locator4 = '4821';
  const prs = ascii('907315');
  const deviceKeyFp = new Uint8Array(32).fill(0xa1);
  const consoleKeyFp = new Uint8Array(32).fill(0xb2);
  const deviceKeySpkiDer = new Uint8Array(91).fill(0x30);
  const repCredHash = new Uint8Array(32).fill(0xc3);
  const leaseHash = new Uint8Array(32).fill(0xd4);
  const cNonce = hexToBytes('000102030405060708090a0b0c0d0e0f');
  const sNonce = hexToBytes('101112131415161718191a1b1c1d1e1f');
  const sid = concatBytes(cNonce, sNonce);
  const serviceVersion = '2.4.0';
  const webCommit = '0123456789abcdef0123456789abcdef01234567';
  const ya = new Uint8Array(32).fill(0x11);
  const yb = new Uint8Array(32).fill(0x22);

  it('runs deterministic full v3 handshake KAT with non-extractable keys and 256-bit HMAC interop', async () => {
    const ci = buildChannelId({ brandId, locator4, deviceKeyFp, consoleKeyFp });
    const adA = buildInitiatorAd({
      sessionId,
      brandId,
      deviceKeyFp,
      deviceKeySpkiDer,
      consoleKeyFp,
      serviceVersion,
      webCommit,
      repCredHash,
      leaseHash,
    });
    const adB = buildResponderAd({
      sessionId,
      brandId,
      deviceKeyFp,
      consoleKeyFp,
      webCommit,
      repCredHash,
      leaseHash,
    });

    const pc = await startDeterministicCPaceForTest({ role: 'initiator', prs, ci, sid, ad: adA, scalar: ya });
    const consoleSide = await startDeterministicCPaceForTest({ role: 'responder', prs, ci, sid, ad: adB, scalar: yb });

    const clientInitBytes = concatBytes(new Uint8Array([0x01]), cNonce);
    const tInitHash = await computeInitTranscriptHash({
      ci,
      sid,
      ya: pc.publicShare,
      adA,
      clientInitBytes,
    });
    expect(tInitHash.length).toBe(32);

    const tHash = await computeTranscriptHash({
      ci,
      sid,
      ya: pc.publicShare,
      adA,
      yb: consoleSide.publicShare,
      adB,
    });
    expect(tHash.length).toBe(32);

    const pcRes = await pc.finish(consoleSide.publicShare, adB);
    const conRes = await consoleSide.finish(pc.publicShare, adA);
    expect(bytesToHex(pcRes.ISK)).toBe(bytesToHex(conRes.ISK));

    const pcKeys = await deriveInitialSessionKeys(pcRes.iskKey, tHash);
    const conKeys = await deriveInitialSessionKeys(conRes.iskKey, tHash);

    // Every derived CryptoKey MUST be non-extractable
    for (const k of [
      conKeys.kcKeyA,
      conKeys.kcKeyB,
      conKeys.restC2h,
      conKeys.restH2c,
      conKeys.liveC2h,
      conKeys.liveH2c,
      conKeys.resumeAuthKey,
      conKeys.resumptionSecret,
    ]) {
      expect(k.extractable).toBe(false);
      await expect(crypto.subtle.exportKey('raw', k)).rejects.toThrow();
    }

    // Verify 256-bit HMAC key length interop against independent raw 32-byte HKDF+HMAC
    const refKcKeyB = await refHkdfDerive32(pcRes.ISK, tHash, ascii('nexus-assist-v3-kc-console-to-pc'));
    const refKcKeyA = await refHkdfDerive32(pcRes.ISK, tHash, ascii('nexus-assist-v3-kc-pc-to-console'));
    const refKcB = await refHmacSha256(refKcKeyB, concatBytes(ascii('nexus-assist-kc-b-v3'), tHash));
    const refKcA = await refHmacSha256(refKcKeyA, concatBytes(ascii('nexus-assist-kc-a-v3'), tHash));

    const kcB = await computeKeyConfirmationB(conKeys.kcKeyB, tHash);
    const kcA = await computeKeyConfirmationA(pcKeys.kcKeyA, tHash);
    expect(bytesToHex(kcB)).toBe(bytesToHex(refKcB));
    expect(bytesToHex(kcA)).toBe(bytesToHex(refKcA));

    expect(await verifyKeyConfirmationB(pcKeys.kcKeyB, tHash, kcB)).toBe(true);
    expect(await verifyKeyConfirmationA(conKeys.kcKeyA, tHash, kcA)).toBe(true);
    // Tampered tag rejected
    const badTag = new Uint8Array(kcB);
    badTag[0] ^= 0x01;
    expect(await verifyKeyConfirmationB(pcKeys.kcKeyB, tHash, badTag)).toBe(false);
    // Cross-direction tag rejected
    expect(await verifyKeyConfirmationB(pcKeys.kcKeyB, tHash, kcA)).toBe(false);
    expect(await verifyKeyConfirmationA(conKeys.kcKeyA, tHash, kcB)).toBe(false);

    // Sealed ClientFinishAck round-trip on REST leg epoch 0
    const conRest = new AssistAeadChannel({
      sessionId,
      leg: AssistLeg.REST,
      epoch: 0,
      sendDir: AssistDir.CLIENT_TO_HOST,
      recvDir: AssistDir.HOST_TO_CLIENT,
      sendKey: conKeys.restC2h,
      recvKey: conKeys.restH2c,
    });
    const pcRest = new AssistAeadChannel({
      sessionId,
      leg: AssistLeg.REST,
      epoch: 0,
      sendDir: AssistDir.HOST_TO_CLIENT,
      recvDir: AssistDir.CLIENT_TO_HOST,
      sendKey: pcKeys.restH2c,
      recvKey: pcKeys.restC2h,
    });

    const ackPt = ascii('{"t":"client_ready","epoch":0}');
    const ackFrame = await conRest.seal(ackPt);
    const openedAck = await pcRest.open(ackFrame);
    expect(bytesToHex(openedAck)).toBe(bytesToHex(ackPt));
  });

  it('runs deterministic epoch 1 and epoch 2 resumption KATs with 256-bit HMAC interop', async () => {
    const ci = buildChannelId({ brandId, locator4, deviceKeyFp, consoleKeyFp });
    const adA = buildInitiatorAd({
      sessionId,
      brandId,
      deviceKeyFp,
      deviceKeySpkiDer,
      consoleKeyFp,
      serviceVersion,
      webCommit,
      repCredHash,
      leaseHash,
    });
    const adB = buildResponderAd({
      sessionId,
      brandId,
      deviceKeyFp,
      consoleKeyFp,
      webCommit,
      repCredHash,
      leaseHash,
    });

    const pc = await startDeterministicCPaceForTest({ role: 'initiator', prs, ci, sid, ad: adA, scalar: ya });
    const con = await startDeterministicCPaceForTest({ role: 'responder', prs, ci, sid, ad: adB, scalar: yb });
    const tHash = await computeTranscriptHash({
      ci,
      sid,
      ya: pc.publicShare,
      adA,
      yb: con.publicShare,
      adB,
    });
    const pcRes = await pc.finish(con.publicShare, adB);
    const conRes = await con.finish(pc.publicShare, adA);

    const epoch0Pc = await deriveInitialSessionKeys(pcRes.iskKey, tHash);
    const epoch0Con = await deriveInitialSessionKeys(conRes.iskKey, tHash);

    // Reference raw epoch 0 resumption secrets
    const refRes0 = await refHkdfDerive32(pcRes.ISK, tHash, ascii('nexus-assist-v3-resumption'));
    const refAuth0 = await refHkdfDerive32(pcRes.ISK, tHash, ascii('nexus-assist-v3-resume-auth'));

    // Epoch 1 deterministic ephemeral X25519
    const cNonce1 = hexToBytes('202122232425262728292a2b2c2d2e2f');
    const sNonce1 = hexToBytes('303132333435363738393a3b3c3d3e3f');
    const basepoint = new Uint8Array(32);
    basepoint[0] = 9;
    const ec1Key = await importX25519PrivateKeyForTest(new Uint8Array(32).fill(0x33));
    const es1Key = await importX25519PrivateKeyForTest(new Uint8Array(32).fill(0x44));
    const ec1Pub = await x25519ScalarMultVfy(ec1Key, basepoint);
    const es1Pub = await x25519ScalarMultVfy(es1Key, basepoint);
    const dh1Con = await x25519ScalarMultVfy(ec1Key, es1Pub);
    const dh1Pc = await x25519ScalarMultVfy(es1Key, ec1Pub);
    expect(bytesToHex(dh1Con)).toBe(bytesToHex(dh1Pc));

    // MAC_R1 check
    const macParams1 = { sessionId, epoch: 1, cNonce: cNonce1, clientEphemeralPub: ec1Pub, leaseHash };
    const macR1 = await computeResumptionInitMac(epoch0Con.resumeAuthKey, macParams1);
    expect(await verifyResumptionInitMac(epoch0Pc.resumeAuthKey, macR1, macParams1)).toBe(true);
    expect(
      await verifyResumptionInitMac(epoch0Pc.resumeAuthKey, macR1, { ...macParams1, epoch: 2 }),
    ).toBe(false);

    // Verify MAC_R1 matches raw 32-byte HMAC reference
    const r1Ref = await refHmacSha256(
      refAuth0,
      concatBytes(
        ascii('nexus-assist-resume-init-v3'),
        hexToBytes('0003'),
        hexToBytes('0024'),
        ascii(sessionId),
        hexToBytes('00000001'),
        cNonce1,
        ec1Pub,
        leaseHash,
      ),
    );
    expect(bytesToHex(macR1)).toBe(bytesToHex(r1Ref));

    const rHash1 = await computeResumptionTranscriptHash({
      sessionId,
      epoch: 1,
      tHash,
      cNonce: cNonce1,
      sNonce: sNonce1,
      clientEphemeralPub: ec1Pub,
      serverEphemeralPub: es1Pub,
      leaseHash,
    });

    const epoch1Pc = await deriveResumptionSessionKeysFromDh(epoch0Pc.resumptionSecret, dh1Pc, rHash1);
    const epoch1Con = await deriveResumptionSessionKeysFromDh(epoch0Con.resumptionSecret, dh1Con, rHash1);

    // Reference epoch 1 key derivation
    const refPskSalt1 = await refHkdfDerive32(
      refRes0,
      new Uint8Array(new ArrayBuffer(32)),
      concatBytes(ascii('nexus-assist-v3-resume-psk-salt'), rHash1),
    );
    const refKcA1Key = await refHkdfDerive32(
      dh1Pc,
      refPskSalt1,
      concatBytes(ascii('nexus-assist-v3-resume-kc-pc-to-console'), rHash1),
    );
    const refKcB1Key = await refHkdfDerive32(
      dh1Pc,
      refPskSalt1,
      concatBytes(ascii('nexus-assist-v3-resume-kc-console-to-pc'), rHash1),
    );
    const refKcA1 = await refHmacSha256(refKcA1Key, concatBytes(ascii('nexus-assist-resume-kc-a-v3'), rHash1));
    const refKcB1 = await refHmacSha256(refKcB1Key, concatBytes(ascii('nexus-assist-resume-kc-b-v3'), rHash1));

    const kcA1 = await computeResumptionKeyConfirmationA(epoch1Pc.kcKeyA, rHash1);
    const kcB1 = await computeResumptionKeyConfirmationB(epoch1Con.kcKeyB, rHash1);
    expect(bytesToHex(kcA1)).toBe(bytesToHex(refKcA1));
    expect(bytesToHex(kcB1)).toBe(bytesToHex(refKcB1));
    expect(await verifyResumptionKeyConfirmationA(epoch1Con.kcKeyA, rHash1, kcA1)).toBe(true);
    expect(await verifyResumptionKeyConfirmationB(epoch1Pc.kcKeyB, rHash1, kcB1)).toBe(true);

    // Epoch 2 using production startResumptionEphemeral()
    const conEph2 = await startResumptionEphemeral();
    const pcEph2 = await startResumptionEphemeral();
    const cNonce2 = hexToBytes('404142434445464748494a4b4c4d4e4f');
    const sNonce2 = hexToBytes('505152535455565758595a5b5c5d5e5f');
    const rHash2 = await computeResumptionTranscriptHash({
      sessionId,
      epoch: 2,
      tHash,
      cNonce: cNonce2,
      sNonce: sNonce2,
      clientEphemeralPub: conEph2.publicKey,
      serverEphemeralPub: pcEph2.publicKey,
      leaseHash,
    });

    const epoch2Con = await conEph2.deriveKeys(epoch1Con.resumptionSecret, pcEph2.publicKey, rHash2);
    const epoch2Pc = await pcEph2.deriveKeys(epoch1Pc.resumptionSecret, conEph2.publicKey, rHash2);

    const kcA2 = await computeResumptionKeyConfirmationA(epoch2Pc.kcKeyA, rHash2);
    const kcB2 = await computeResumptionKeyConfirmationB(epoch2Con.kcKeyB, rHash2);
    expect(await verifyResumptionKeyConfirmationA(epoch2Con.kcKeyA, rHash2, kcA2)).toBe(true);
    expect(await verifyResumptionKeyConfirmationB(epoch2Pc.kcKeyB, rHash2, kcB2)).toBe(true);

    // Single-use enforcement on ResumptionEphemeral
    await expect(
      conEph2.deriveKeys(epoch1Con.resumptionSecret, pcEph2.publicKey, rHash2),
    ).rejects.toMatchObject({ code: 'SESSION_CONSUMED' });

    // Low-order peer share aborts and leaves resumptionSecretPrev usable for retry
    const conEphBad = await startResumptionEphemeral();
    await expect(
      conEphBad.deriveKeys(epoch1Con.resumptionSecret, new Uint8Array(32), rHash2),
    ).rejects.toMatchObject({ code: 'CPACE_ABORT' });
    // Retry with fresh ephemeral succeeds with unchanged epoch1Con.resumptionSecret
    const conEphRetry = await startResumptionEphemeral();
    const pcEphRetry = await startResumptionEphemeral();
    const retryKeys = await conEphRetry.deriveKeys(epoch1Con.resumptionSecret, pcEphRetry.publicKey, rHash2);
    expect(retryKeys.restC2h.extractable).toBe(false);
  });

  it('computes tab_code in XXXX-XXXX format and signs P-256 preimages in 64-byte IEEE P1363 format', async () => {
    const code1 = await computeTabCode('dGVzdC1iaW5kLWlkLTEyMzQ', consoleKeyFp);
    const code2 = await computeTabCode('dGVzdC1iaW5kLWlkLTEyMzQ', consoleKeyFp);
    expect(code1).toMatch(/^[0-9A-F]{4}-[0-9A-F]{4}$/);
    expect(code1).toBe(code2);

    const kp = await crypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['sign', 'verify'],
    );
    const msgs = [
      buildClientInitSigMessage(cNonce, repCredHash, leaseHash),
      buildServerCPaceSigMessage(new Uint8Array(32).fill(1)),
      buildConsoleSigMessage(new Uint8Array(32).fill(2), new Uint8Array(32).fill(3)),
      buildDeviceSigMessage(new Uint8Array(32).fill(4)),
    ];
    for (const msg of msgs) {
      const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, kp.privateKey, msg));
      expect(sig.length).toBe(64);
      const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, kp.publicKey, sig, msg);
      expect(ok).toBe(true);
    }
  });
});
