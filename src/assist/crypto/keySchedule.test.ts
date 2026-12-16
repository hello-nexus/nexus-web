// @vitest-environment node
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  AssistAeadChannel,
  AssistDir,
  AssistLeg,
  buildAeadAad,
  buildAeadNonce,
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
import type { EpochSessionKeys } from './index.ts';
import {
  deriveResumptionSessionKeysFromDh,
  importX25519PrivateKeyForTest,
} from './testing.ts';

// SHA-256 recorded in plans/remote-assist/vectors/README.md (spec repo ra-phase0-spec).
const EXPECTED_VECTORS_SHA256 =
  '34464b2675f9d1e1a8cecb11d17abb570f4a8a252adfe0142ea9a46a1e07c0a5';

interface AeadFrameVector {
  leg: AssistLeg;
  dir: AssistDir;
  epoch: number;
  counter: number;
  plaintext_hex: string;
  plaintext_utf8: string;
  nonce_hex: string;
  aad_hex: string;
  ciphertext_hex: string;
  tag_hex: string;
  frame_hex: string;
}

interface ResumptionEpochVector {
  epoch: number;
  inputs: {
    session_id: string;
    c_nonce_hex: string;
    s_nonce_hex: string;
    e_c_priv_hex: string;
    e_s_priv_hex: string;
    e_c_pub_hex: string;
    e_s_pub_hex: string;
    lease_hash_hex: string;
  };
  outputs: {
    dh_shared_hex: string;
    mac_r1_hex: string;
    r_hash_hex: string;
    psk_salt_hex: string;
    keys: Record<string, string>;
    kc_a_hex: string;
    kc_b_hex: string;
    aead_frames: AeadFrameVector[];
  };
}

interface AssistV3Vectors {
  schema_version: number;
  spec_tag: string;
  protocol_version: number;
  cpace_interop_v0: {
    prs_hex: string;
    ci_hex: string;
    sid_hex: string;
    ada_hex: string;
    adb_hex: string;
    ya_hex: string;
    yb_hex: string;
    expected: {
      g_hex: string;
      ya_pub_hex: string;
      yb_pub_hex: string;
      k_hex: string;
      isk_hex: string;
    };
  };
  handshake_v3: {
    inputs: {
      session_id: string;
      brand_id: string;
      locator_4: string;
      service_version: string;
      web_commit: string;
      device_key_spki_der_hex: string;
      console_key_spki_der_hex: string;
      device_key_fp_hex: string;
      console_key_fp_hex: string;
      rep_cred_hash_hex: string;
      lease_hash_hex: string;
      c_nonce_hex: string;
      s_nonce_hex: string;
      sid_hex: string;
      client_init_bytes_hex: string;
      client_init_hash_hex: string;
      ya_pub_hex: string;
      yb_pub_hex: string;
      isk_hex: string;
    };
    outputs: {
      ci_hex: string;
      ada_hex: string;
      adb_hex: string;
      t_init_hash_hex: string;
      t_hash_hex: string;
      signature_preimages: {
        init_sig_msg_hex: string;
        server_init_sig_msg_hex: string;
        console_sig_msg_hex: string;
        dev_sig_msg_hex: string;
      };
      keys: Record<string, string>;
      kc_b_hex: string;
      kc_a_hex: string;
      aead_frames: AeadFrameVector[];
    };
  };
  resumption_epochs: ResumptionEpochVector[];
}

const VECTORS_URL = new URL('./assist-v3-vectors.json', import.meta.url);
const VECTORS_RAW_BYTES = readFileSync(VECTORS_URL);
const VECTORS = JSON.parse(VECTORS_RAW_BYTES.toString('utf8')) as AssistV3Vectors;

async function verifyAeadFrameVectors(
  sessionId: string,
  epoch: number,
  keys: EpochSessionKeys,
  frames: readonly AeadFrameVector[],
): Promise<void> {
  const restClient = new AssistAeadChannel({
    sessionId,
    leg: AssistLeg.REST,
    epoch,
    sendDir: AssistDir.CLIENT_TO_HOST,
    recvDir: AssistDir.HOST_TO_CLIENT,
    sendKey: keys.restC2h,
    recvKey: keys.restH2c,
  });
  const restHost = new AssistAeadChannel({
    sessionId,
    leg: AssistLeg.REST,
    epoch,
    sendDir: AssistDir.HOST_TO_CLIENT,
    recvDir: AssistDir.CLIENT_TO_HOST,
    sendKey: keys.restH2c,
    recvKey: keys.restC2h,
  });
  const liveClient = new AssistAeadChannel({
    sessionId,
    leg: AssistLeg.LIVE,
    epoch,
    sendDir: AssistDir.CLIENT_TO_HOST,
    recvDir: AssistDir.HOST_TO_CLIENT,
    sendKey: keys.liveC2h,
    recvKey: keys.liveH2c,
  });
  const liveHost = new AssistAeadChannel({
    sessionId,
    leg: AssistLeg.LIVE,
    epoch,
    sendDir: AssistDir.HOST_TO_CLIENT,
    recvDir: AssistDir.CLIENT_TO_HOST,
    sendKey: keys.liveH2c,
    recvKey: keys.liveC2h,
  });

  for (const fv of frames) {
    expect(bytesToHex(buildAeadNonce(fv.dir, fv.counter))).toBe(fv.nonce_hex);
    expect(bytesToHex(buildAeadAad(sessionId, fv.leg, fv.dir, fv.epoch))).toBe(fv.aad_hex);

    const sender =
      fv.leg === AssistLeg.REST
        ? fv.dir === AssistDir.CLIENT_TO_HOST
          ? restClient
          : restHost
        : fv.dir === AssistDir.CLIENT_TO_HOST
          ? liveClient
          : liveHost;
    const receiver =
      fv.leg === AssistLeg.REST
        ? fv.dir === AssistDir.CLIENT_TO_HOST
          ? restHost
          : restClient
        : fv.dir === AssistDir.CLIENT_TO_HOST
          ? liveHost
          : liveClient;

    const pt = hexToBytes(fv.plaintext_hex);
    const sealed = await sender.seal(pt);
    expect(bytesToHex(sealed)).toBe(fv.frame_hex);

    const opened = await receiver.open(hexToBytes(fv.frame_hex));
    expect(bytesToHex(opened)).toBe(fv.plaintext_hex);
  }
}

describe('Nexus Assist v3 independent reference vectors', () => {
  it('verifies assist-v3-vectors.json SHA-256 matches spec repo README', () => {
    const actualSha256 = createHash('sha256').update(VECTORS_RAW_BYTES).digest('hex');
    expect(actualSha256).toBe(EXPECTED_VECTORS_SHA256);
    expect(VECTORS.spec_tag).toBe('ra-spec-frozen-v3');
    expect(VECTORS.protocol_version).toBe(0x0003);
  });

  it('matches all handshake v3 transcript, key schedule, KC, signature preimage, and epoch 0 AEAD vectors', async () => {
    const inp = VECTORS.handshake_v3.inputs;
    const out = VECTORS.handshake_v3.outputs;

    const deviceKeyFp = hexToBytes(inp.device_key_fp_hex);
    const consoleKeyFp = hexToBytes(inp.console_key_fp_hex);
    const deviceKeySpkiDer = hexToBytes(inp.device_key_spki_der_hex);
    const repCredHash = hexToBytes(inp.rep_cred_hash_hex);
    const leaseHash = hexToBytes(inp.lease_hash_hex);
    const cNonce = hexToBytes(inp.c_nonce_hex);
    const sid = hexToBytes(inp.sid_hex);
    const ya = hexToBytes(inp.ya_pub_hex);
    const yb = hexToBytes(inp.yb_pub_hex);
    const clientInitBytes = hexToBytes(inp.client_init_bytes_hex);
    const clientInitHash = hexToBytes(inp.client_init_hash_hex);

    const ci = buildChannelId({
      brandId: inp.brand_id,
      locator4: inp.locator_4,
      deviceKeyFp,
      consoleKeyFp,
    });
    expect(bytesToHex(ci)).toBe(out.ci_hex);

    const adA = buildInitiatorAd({
      sessionId: inp.session_id,
      brandId: inp.brand_id,
      deviceKeyFp,
      deviceKeySpkiDer,
      consoleKeyFp,
      serviceVersion: inp.service_version,
      webCommit: inp.web_commit,
      repCredHash,
      leaseHash,
    });
    expect(bytesToHex(adA)).toBe(out.ada_hex);

    const adB = buildResponderAd({
      sessionId: inp.session_id,
      brandId: inp.brand_id,
      deviceKeyFp,
      consoleKeyFp,
      webCommit: inp.web_commit,
      repCredHash,
      leaseHash,
    });
    expect(bytesToHex(adB)).toBe(out.adb_hex);

    const tInitFromBytes = await computeInitTranscriptHash({
      ci,
      sid,
      ya,
      adA,
      clientInitBytes,
    });
    const tInitFromHash = await computeInitTranscriptHash({
      ci,
      sid,
      ya,
      adA,
      clientInitHash,
    });
    expect(bytesToHex(tInitFromBytes)).toBe(out.t_init_hash_hex);
    expect(bytesToHex(tInitFromHash)).toBe(out.t_init_hash_hex);

    const tHash = await computeTranscriptHash({ ci, sid, ya, adA, yb, adB });
    expect(bytesToHex(tHash)).toBe(out.t_hash_hex);

    const iskKey = await crypto.subtle.importKey(
      'raw',
      hexToBytes(inp.isk_hex),
      'HKDF',
      false,
      ['deriveKey', 'deriveBits'],
    );
    const keys = await deriveInitialSessionKeys(iskKey, tHash);

    // Every derived CryptoKey MUST be non-extractable
    for (const k of [
      keys.kcKeyA,
      keys.kcKeyB,
      keys.restC2h,
      keys.restH2c,
      keys.liveC2h,
      keys.liveH2c,
      keys.resumeAuthKey,
      keys.resumptionSecret,
    ]) {
      expect(k.extractable).toBe(false);
      await expect(crypto.subtle.exportKey('raw', k)).rejects.toThrow();
    }

    const kcB = await computeKeyConfirmationB(keys.kcKeyB, tHash);
    const kcA = await computeKeyConfirmationA(keys.kcKeyA, tHash);
    expect(bytesToHex(kcB)).toBe(out.kc_b_hex);
    expect(bytesToHex(kcA)).toBe(out.kc_a_hex);

    expect(await verifyKeyConfirmationB(keys.kcKeyB, tHash, kcB)).toBe(true);
    expect(await verifyKeyConfirmationA(keys.kcKeyA, tHash, kcA)).toBe(true);
    const badTag = new Uint8Array(kcB);
    badTag[0] ^= 0x01;
    expect(await verifyKeyConfirmationB(keys.kcKeyB, tHash, badTag)).toBe(false);
    expect(await verifyKeyConfirmationB(keys.kcKeyB, tHash, kcA)).toBe(false);
    expect(await verifyKeyConfirmationA(keys.kcKeyA, tHash, kcB)).toBe(false);

    // Signature preimages
    expect(bytesToHex(buildClientInitSigMessage(cNonce, repCredHash, leaseHash))).toBe(
      out.signature_preimages.init_sig_msg_hex,
    );
    expect(bytesToHex(buildServerCPaceSigMessage(tInitFromBytes))).toBe(
      out.signature_preimages.server_init_sig_msg_hex,
    );
    expect(bytesToHex(buildConsoleSigMessage(tHash, kcB))).toBe(
      out.signature_preimages.console_sig_msg_hex,
    );
    expect(bytesToHex(buildDeviceSigMessage(tHash))).toBe(
      out.signature_preimages.dev_sig_msg_hex,
    );

    // Epoch 0 AEAD frames (REST and LIVE legs, both directions)
    await verifyAeadFrameVectors(inp.session_id, 0, keys, out.aead_frames);
  });

  it('matches chained resumption epochs 1 and 2 vectors (MAC_R1, R_hash, keys, KC, and AEAD)', async () => {
    const inp0 = VECTORS.handshake_v3.inputs;
    const out0 = VECTORS.handshake_v3.outputs;
    const tHash = hexToBytes(out0.t_hash_hex);

    const iskKey = await crypto.subtle.importKey(
      'raw',
      hexToBytes(inp0.isk_hex),
      'HKDF',
      false,
      ['deriveKey', 'deriveBits'],
    );
    let prevKeys = await deriveInitialSessionKeys(iskKey, tHash);

    const basepoint = new Uint8Array(32);
    basepoint[0] = 9;

    expect(VECTORS.resumption_epochs.length).toBe(2);
    for (const ep of VECTORS.resumption_epochs) {
      const ecPriv = await importX25519PrivateKeyForTest(hexToBytes(ep.inputs.e_c_priv_hex));
      const esPriv = await importX25519PrivateKeyForTest(hexToBytes(ep.inputs.e_s_priv_hex));
      const ecPub = await x25519ScalarMultVfy(ecPriv, basepoint);
      const esPub = await x25519ScalarMultVfy(esPriv, basepoint);
      expect(bytesToHex(ecPub)).toBe(ep.inputs.e_c_pub_hex);
      expect(bytesToHex(esPub)).toBe(ep.inputs.e_s_pub_hex);

      const dhC = await x25519ScalarMultVfy(ecPriv, esPub);
      const dhS = await x25519ScalarMultVfy(esPriv, ecPub);
      expect(bytesToHex(dhC)).toBe(ep.outputs.dh_shared_hex);
      expect(bytesToHex(dhS)).toBe(ep.outputs.dh_shared_hex);

      const cNonce = hexToBytes(ep.inputs.c_nonce_hex);
      const sNonce = hexToBytes(ep.inputs.s_nonce_hex);
      const leaseHash = hexToBytes(ep.inputs.lease_hash_hex);

      const macParams = {
        sessionId: ep.inputs.session_id,
        epoch: ep.epoch,
        cNonce,
        clientEphemeralPub: ecPub,
        leaseHash,
      };
      const macR1 = await computeResumptionInitMac(prevKeys.resumeAuthKey, macParams);
      expect(bytesToHex(macR1)).toBe(ep.outputs.mac_r1_hex);
      expect(await verifyResumptionInitMac(prevKeys.resumeAuthKey, macR1, macParams)).toBe(true);
      expect(
        await verifyResumptionInitMac(prevKeys.resumeAuthKey, macR1, {
          ...macParams,
          epoch: ep.epoch + 1,
        }),
      ).toBe(false);

      const rHash = await computeResumptionTranscriptHash({
        sessionId: ep.inputs.session_id,
        epoch: ep.epoch,
        tHash,
        cNonce,
        sNonce,
        clientEphemeralPub: ecPub,
        serverEphemeralPub: esPub,
        leaseHash,
      });
      expect(bytesToHex(rHash)).toBe(ep.outputs.r_hash_hex);

      const nextKeys = await deriveResumptionSessionKeysFromDh(
        prevKeys.resumptionSecret,
        dhC,
        rHash,
      );
      for (const k of [
        nextKeys.kcKeyA,
        nextKeys.kcKeyB,
        nextKeys.restC2h,
        nextKeys.restH2c,
        nextKeys.liveC2h,
        nextKeys.liveH2c,
        nextKeys.resumeAuthKey,
        nextKeys.resumptionSecret,
      ]) {
        expect(k.extractable).toBe(false);
      }

      const kcA = await computeResumptionKeyConfirmationA(nextKeys.kcKeyA, rHash);
      const kcB = await computeResumptionKeyConfirmationB(nextKeys.kcKeyB, rHash);
      expect(bytesToHex(kcA)).toBe(ep.outputs.kc_a_hex);
      expect(bytesToHex(kcB)).toBe(ep.outputs.kc_b_hex);
      expect(await verifyResumptionKeyConfirmationA(nextKeys.kcKeyA, rHash, kcA)).toBe(true);
      expect(await verifyResumptionKeyConfirmationB(nextKeys.kcKeyB, rHash, kcB)).toBe(true);

      await verifyAeadFrameVectors(ep.inputs.session_id, ep.epoch, nextKeys, ep.outputs.aead_frames);

      prevKeys = nextKeys;
    }

    // Production startResumptionEphemeral(): single-use, low-order abort, and retry
    const conEph = await startResumptionEphemeral();
    const pcEph = await startResumptionEphemeral();
    const rHashLive = hexToBytes(VECTORS.resumption_epochs[1].outputs.r_hash_hex);
    const liveCon = await conEph.deriveKeys(prevKeys.resumptionSecret, pcEph.publicKey, rHashLive);
    const livePc = await pcEph.deriveKeys(prevKeys.resumptionSecret, conEph.publicKey, rHashLive);
    const liveKcA = await computeResumptionKeyConfirmationA(livePc.kcKeyA, rHashLive);
    expect(await verifyResumptionKeyConfirmationA(liveCon.kcKeyA, rHashLive, liveKcA)).toBe(true);

    await expect(
      conEph.deriveKeys(prevKeys.resumptionSecret, pcEph.publicKey, rHashLive),
    ).rejects.toMatchObject({ code: 'SESSION_CONSUMED' });

    const conEphBad = await startResumptionEphemeral();
    await expect(
      conEphBad.deriveKeys(prevKeys.resumptionSecret, new Uint8Array(32), rHashLive),
    ).rejects.toMatchObject({ code: 'CPACE_ABORT' });

    const conEphRetry = await startResumptionEphemeral();
    const pcEphRetry = await startResumptionEphemeral();
    const retryKeys = await conEphRetry.deriveKeys(
      prevKeys.resumptionSecret,
      pcEphRetry.publicKey,
      rHashLive,
    );
    expect(retryKeys.restC2h.extractable).toBe(false);
  });

  it('rejects startResumptionEphemeral.deriveKeys when disposed while in flight', async () => {
    const inp0 = VECTORS.handshake_v3.inputs;
    const tHash = hexToBytes(VECTORS.handshake_v3.outputs.t_hash_hex);
    const iskKey = await crypto.subtle.importKey(
      'raw',
      hexToBytes(inp0.isk_hex),
      'HKDF',
      false,
      ['deriveKey', 'deriveBits'],
    );
    const prevKeys = await deriveInitialSessionKeys(iskKey, tHash);
    const rHashLive = hexToBytes(VECTORS.resumption_epochs[0].outputs.r_hash_hex);

    // Dispose during x25519ScalarMultVfy (first subtle.deriveBits call)
    {
      const conEph = await startResumptionEphemeral();
      const pcEph = await startResumptionEphemeral();
      const origDeriveBits = crypto.subtle.deriveBits.bind(crypto.subtle);
      const spy = vi
        .spyOn(crypto.subtle, 'deriveBits')
        .mockImplementationOnce(async (algorithm, baseKey, length) => {
          const out = await origDeriveBits(algorithm, baseKey, length);
          conEph.dispose();
          return out;
        });
      try {
        await expect(
          conEph.deriveKeys(prevKeys.resumptionSecret, pcEph.publicKey, rHashLive),
        ).rejects.toMatchObject({
          code: 'SESSION_CONSUMED',
          message: 'Resumption ephemeral key disposed during deriveKeys',
        });
        expect(spy).toHaveBeenCalledTimes(1);
      } finally {
        spy.mockRestore();
      }
    }

    // Dispose during deriveResumptionSessionKeysFromDh (after x25519ScalarMultVfy resolves)
    {
      const conEph = await startResumptionEphemeral();
      const pcEph = await startResumptionEphemeral();
      const origDeriveBits = crypto.subtle.deriveBits.bind(crypto.subtle);
      let callCount = 0;
      const spy = vi
        .spyOn(crypto.subtle, 'deriveBits')
        .mockImplementation(async (algorithm, baseKey, length) => {
          callCount += 1;
          const out = await origDeriveBits(algorithm, baseKey, length);
          if (callCount === 2) {
            conEph.dispose();
          }
          return out;
        });
      try {
        await expect(
          conEph.deriveKeys(prevKeys.resumptionSecret, pcEph.publicKey, rHashLive),
        ).rejects.toMatchObject({
          code: 'SESSION_CONSUMED',
          message: 'Resumption ephemeral key disposed during deriveKeys',
        });
        expect(callCount).toBeGreaterThanOrEqual(2);
      } finally {
        spy.mockRestore();
      }
    }
  });

  it('snapshots computeInitTranscriptHash inputs before awaiting clientInitBytes digest', async () => {
    const inp = VECTORS.handshake_v3.inputs;
    const out = VECTORS.handshake_v3.outputs;

    const ci = hexToBytes(out.ci_hex);
    const sid = hexToBytes(inp.sid_hex);
    const ya = hexToBytes(inp.ya_pub_hex);
    const adA = hexToBytes(out.ada_hex);
    const clientInitBytes = hexToBytes(inp.client_init_bytes_hex);

    const origDigest = crypto.subtle.digest.bind(crypto.subtle);
    const digestSpy = vi
      .spyOn(crypto.subtle, 'digest')
      .mockImplementationOnce(async (algorithm, data) => {
        // Mutate every caller-owned buffer while sha256(clientInitBytes) is in flight
        ci.fill(0xff);
        sid.fill(0xee);
        ya.fill(0xdd);
        adA.fill(0xcc);
        clientInitBytes.fill(0xbb);
        return origDigest(algorithm, data);
      });
    try {
      const hash = await computeInitTranscriptHash({
        ci,
        sid,
        ya,
        adA,
        clientInitBytes,
      });
      expect(digestSpy).toHaveBeenCalledTimes(2);
      expect(bytesToHex(hash)).toBe(out.t_init_hash_hex);
    } finally {
      digestSpy.mockRestore();
    }
  });

  it('computes tab_code in XXXX-XXXX format and signs P-256 preimages in 64-byte IEEE P1363 format', async () => {
    const inp = VECTORS.handshake_v3.inputs;
    const consoleKeyFp = hexToBytes(inp.console_key_fp_hex);
    const cNonce = hexToBytes(inp.c_nonce_hex);
    const repCredHash = hexToBytes(inp.rep_cred_hash_hex);
    const leaseHash = hexToBytes(inp.lease_hash_hex);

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
      buildServerCPaceSigMessage(hexToBytes(VECTORS.handshake_v3.outputs.t_init_hash_hex)),
      buildConsoleSigMessage(
        hexToBytes(VECTORS.handshake_v3.outputs.t_hash_hex),
        hexToBytes(VECTORS.handshake_v3.outputs.kc_b_hex),
      ),
      buildDeviceSigMessage(hexToBytes(VECTORS.handshake_v3.outputs.t_hash_hex)),
    ];
    for (const msg of msgs) {
      const sig = new Uint8Array(
        await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, kp.privateKey, msg),
      );
      expect(sig.length).toBe(64);
      const ok = await crypto.subtle.verify(
        { name: 'ECDSA', hash: 'SHA-256' },
        kp.publicKey,
        sig,
        msg,
      );
      expect(ok).toBe(true);
    }
  });
});
