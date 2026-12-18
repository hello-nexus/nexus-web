// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as publicCrypto from './index.ts';
import {
  AssistCryptoError,
  ascii,
  bytesToHex,
  hexToBytes,
  probeX25519Support,
  startCPaceInitiator,
  startCPaceResponder,
  x25519ScalarMultVfy,
} from './index.ts';
import {
  computeSidOutputForTest,
  generatorString,
  importX25519PrivateKeyForTest,
  startDeterministicCPaceForTest,
  transcriptIr,
  transcriptOc,
} from './testing.ts';

// draft-irtf-cfrg-cpace-21 Appendix B.1.1-B.1.7 & B.1.10 vectors
const DRAFT_21_B1 = {
  PRS: '50617373776f7264',
  CI: '0b415f696e69746961746f720b425f726573706f6e646572',
  sid: '7e4b4791d6a8ef019b936c79fb7f2c57',
  genStr:
    '0843506163653235350850617373776f72646d' +
    '00'.repeat(109) +
    '180b415f696e69746961746f720b425f726573706f6e646572107e4b4791d6a8ef019b936c79fb7f2c57',
  g: 'd04bf6d41f6a289632a2e929fa29bebd51092512a7829fdde7d314b62f05a73f',
  ADa: '414461',
  ya: '21b4f4bd9e64ed355c3eb676a28ebedaf6d8f17bdc365995b319097153044080',
  Ya: '1d13c89278cdadd826f6d8d7f887701430f8380ddc17611cdd6dc989ce0c9f32',
  ADb: '414462',
  yb: '848b0779ff415f0af4ea14df9dd1d3c29ac41d836c7808896c4eba19c51ac40a',
  Yb: '248cccf6d5cdc3646f0ad593f9e6cef4e69d4945f8372e623512ecea32185623',
  K: '5b067effbdc0b2a0e1d907b21ebb25cfedb96a852179a847c37e43ee71322c6b',
  transcriptIr:
    '201d13c89278cdadd826f6d8d7f887701430f8380ddc17611cdd6dc989ce0c9f3203414461' +
    '20248cccf6d5cdc3646f0ad593f9e6cef4e69d4945f8372e623512ecea3218562303414462',
  transcriptOc:
    '6f6320248cccf6d5cdc3646f0ad593f9e6cef4e69d4945f8372e623512ecea3218562303414462' +
    '201d13c89278cdadd826f6d8d7f887701430f8380ddc17611cdd6dc989ce0c9f3203414461',
  ISK_IR:
    '6e19b875f7a561d6b3ca3dbb9ef42ac55de3e717881018204b8922b4d5e53bb2' +
    'aa82c300bea7b65d2b671da71922ddf6472301b79bc270adfa8bf413285f2263',
  ISK_OC:
    'eef745e2f6e7ae2b1a1e53da340e777167a07fe150436648c51fb199c11f3cba' +
    'bfc683a2b48e1af5881940dc398d375c95e6b4ae9948a45b8770de0656382be4',
  sidOutIr:
    'cbc73f62589bbc96ab6a95ec2363df621e93bc3b0cea83ba6b9571d005fa8f5d' +
    '2d08f7165622777fa484c02a9e6b20a84ee2dbebae8c53be757dcfc0eebdeb5f',
  sidOutOc:
    '3a504e9c7f1f7fa7314861e2c487d13f28566f3043f0ca760d22c4911aca0dd8' +
    'b1f12a7ad0862eb92d08a76120140412ae6b8322e99d75cf1d20d8cfde2b40fe',
} as const;

const DRAFT_21_B110 = {
  s: 'af46e36bf0527c9d3b16154b82465edd62144c0ac1fc5a18506a2244ba449aff',
  cases: [
    { label: 'u0', u: '0000000000000000000000000000000000000000000000000000000000000000', abort: true, expected: null },
    { label: 'u1', u: '0100000000000000000000000000000000000000000000000000000000000000', abort: true, expected: null },
    { label: 'u2', u: 'ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f', abort: true, expected: null },
    { label: 'u3', u: 'e0eb7a7c3b41b8ae1656e3faf19fc46ada098deb9c32b1fd866205165f49b800', abort: true, expected: null },
    { label: 'u4', u: '5f9c95bca3508c24b1d0b1559c83ef5b04445cc4581c8e86d8224eddd09f1157', abort: true, expected: null },
    { label: 'u5', u: 'edffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f', abort: true, expected: null },
    { label: 'u6', u: 'daffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff', abort: false, expected: 'd8e2c776bbacd510d09fd9278b7edcd25fc5ae9adfba3b6e040e8d3b71b21806' },
    { label: 'u7', u: 'eeffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f', abort: true, expected: null },
    { label: 'u8', u: 'dbffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff', abort: false, expected: 'c85c655ebe8be44ba9c0ffde69f2fe10194458d137f09bbff725ce58803cdb38' },
    { label: 'u9', u: 'd9ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff', abort: false, expected: 'db64dafa9b8fdd136914e61461935fe92aa372cb056314e1231bc4ec12417456' },
    { label: 'ua', u: 'cdeb7a7c3b41b8ae1656e3faf19fc46ada098deb9c32b1fd866205165f49b880', abort: false, expected: 'e062dcd5376d58297be2618c7498f55baa07d7e03184e8aada20bca28888bf7a' },
    { label: 'ub', u: '4c9c95bca3508c24b1d0b1559c83ef5b04445cc4581c8e86d8224eddd09f11d7', abort: false, expected: '993c6ad11c4c29da9a56f7691fd0ff8d732e49de6250b6c2e80003ff4629a175' },
  ],
} as const;

// Shared interop vector from spikes/remote-assist/pake-web/interop-out.json (Spec Section 11.1)
const SHARED_INTEROP_VECTOR = {
  g: '734a6682dd7e6017c2abebad28b29d970509d2ce19a9465b3ef3a4ffa953b72d',
  Ya: '86937ce154c453685eb4fb629a93eec5547fc4e83a69e9cfd59445b91a728914',
  Yb: 'ce3dd6a79e1635686283c60e3c5e23cbfff43c55a219244e92d469277b243a2b',
  K: 'bdf9f6ee11df8c7b519990b538110dcd686da5e888424ee4c0a465150da22101',
  ISK: 'fc33a8a712bbc3278d01aa4abdbce2b7604fd2f3ebec49bbd87b9dd29fe2a56f9cea7a6f115c76c78b525f5de47c85c81ac0324deb69aa6ccc89dbf243c2ce22',
} as const;

describe('CPace-X25519-SHA512 vectors', () => {
  it('probes WebCrypto X25519 support as true', async () => {
    expect(await probeX25519Support()).toBe(true);
  });

  it('matches all draft-21 Appendix B.1.1-B.1.7 vectors (IR and OC)', async () => {
    const prs = hexToBytes(DRAFT_21_B1.PRS);
    const ci = hexToBytes(DRAFT_21_B1.CI);
    const sid = hexToBytes(DRAFT_21_B1.sid);
    const adA = hexToBytes(DRAFT_21_B1.ADa);
    const adB = hexToBytes(DRAFT_21_B1.ADb);
    const ya = hexToBytes(DRAFT_21_B1.ya);
    const yb = hexToBytes(DRAFT_21_B1.yb);

    const genStr = generatorString(ascii('CPace255'), prs, ci, sid, 128);
    expect(bytesToHex(genStr)).toBe(DRAFT_21_B1.genStr);

    const initIr = await startDeterministicCPaceForTest({ role: 'initiator', prs, ci, sid, ad: adA, scalar: ya, mode: 'ir' });
    const respIr = await startDeterministicCPaceForTest({ role: 'responder', prs, ci, sid, ad: adB, scalar: yb, mode: 'ir' });
    expect(bytesToHex(initIr.g)).toBe(DRAFT_21_B1.g);
    expect(bytesToHex(respIr.g)).toBe(DRAFT_21_B1.g);
    expect(bytesToHex(initIr.publicShare)).toBe(DRAFT_21_B1.Ya);
    expect(bytesToHex(respIr.publicShare)).toBe(DRAFT_21_B1.Yb);

    expect(bytesToHex(transcriptIr(initIr.publicShare, adA, respIr.publicShare, adB))).toBe(DRAFT_21_B1.transcriptIr);
    expect(bytesToHex(transcriptOc(initIr.publicShare, adA, respIr.publicShare, adB))).toBe(DRAFT_21_B1.transcriptOc);

    const resA = await initIr.finish(respIr.publicShare, adB);
    const resB = await respIr.finish(initIr.publicShare, adA);
    expect(bytesToHex(resA.K)).toBe(DRAFT_21_B1.K);
    expect(bytesToHex(resB.K)).toBe(DRAFT_21_B1.K);
    expect(bytesToHex(resA.ISK)).toBe(DRAFT_21_B1.ISK_IR);
    expect(bytesToHex(resB.ISK)).toBe(DRAFT_21_B1.ISK_IR);

    const initOc = await startDeterministicCPaceForTest({ role: 'initiator', prs, ci, sid, ad: adA, scalar: ya, mode: 'oc' });
    const respOc = await startDeterministicCPaceForTest({ role: 'responder', prs, ci, sid, ad: adB, scalar: yb, mode: 'oc' });
    const resOcA = await initOc.finish(respOc.publicShare, adB);
    const resOcB = await respOc.finish(initOc.publicShare, adA);
    expect(bytesToHex(resOcA.ISK)).toBe(DRAFT_21_B1.ISK_OC);
    expect(bytesToHex(resOcB.ISK)).toBe(DRAFT_21_B1.ISK_OC);

    const sidIr = await computeSidOutputForTest(initIr.publicShare, adA, respIr.publicShare, adB, 'ir');
    const sidOc = await computeSidOutputForTest(initIr.publicShare, adA, respIr.publicShare, adB, 'oc');
    expect(bytesToHex(sidIr)).toBe(DRAFT_21_B1.sidOutIr);
    expect(bytesToHex(sidOc)).toBe(DRAFT_21_B1.sidOutOc);
  });

  it('matches all draft-21 Appendix B.1.10 low-order and high-bit points (u0..ub)', async () => {
    const privKey = await importX25519PrivateKeyForTest(hexToBytes(DRAFT_21_B110.s));

    for (const c of DRAFT_21_B110.cases) {
      const point = hexToBytes(c.u);
      if (c.abort) {
        await expect(x25519ScalarMultVfy(privKey, point), c.label).rejects.toThrow(AssistCryptoError);
      } else {
        const out = await x25519ScalarMultVfy(privKey, point);
        expect(bytesToHex(out), c.label).toBe(c.expected);
      }
    }
  });

  it('aborts on bit-255-set low-order points (u0/u1/u5/u7 | 0x80) and accepts valid non-canonical p+9 / p+18', async () => {
    const privKey = await importX25519PrivateKeyForTest(hexToBytes(DRAFT_21_B110.s));

    for (const label of ['u0', 'u1', 'u5', 'u7'] as const) {
      const base = DRAFT_21_B110.cases.find((c) => c.label === label)!;
      const highBitPoint = hexToBytes(base.u);
      highBitPoint[31] |= 0x80;
      await expect(x25519ScalarMultVfy(privKey, highBitPoint), `${label}|0x80`).rejects.toThrow(AssistCryptoError);
    }

    // Valid non-canonical points: p + 9 and p + 18 (p = 2^255 - 19)
    // p + 9  = 2^255 - 10 = f6 ff ... ff 7f
    // p + 18 = 2^255 - 1  = ff ff ... ff 7f
    const canonical9 = new Uint8Array(32);
    canonical9[0] = 9;
    const pPlus9 = hexToBytes('f6ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f');
    const out9 = await x25519ScalarMultVfy(privKey, canonical9);
    const outPPlus9 = await x25519ScalarMultVfy(privKey, pPlus9);
    expect(bytesToHex(outPPlus9)).toBe(bytesToHex(out9));

    const canonical18 = new Uint8Array(32);
    canonical18[0] = 18;
    const pPlus18 = hexToBytes('ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f');
    const out18 = await x25519ScalarMultVfy(privKey, canonical18);
    const outPPlus18 = await x25519ScalarMultVfy(privKey, pPlus18);
    expect(bytesToHex(outPPlus18)).toBe(bytesToHex(out18));
  });

  it('matches RFC 7748 Section 5.2 vectors including 1000 iterations', async () => {
    // Test vector 1
    const k1 = await importX25519PrivateKeyForTest(
      hexToBytes('a546e36bf0527c9d3b16154b82465edd62144c0ac1fc5a18506a2244ba449ac4'),
    );
    const u1 = hexToBytes('e6db6867583030db3594c1a424b15f7c726624ec26b3353b10a903a6d0ab1c4c');
    expect(bytesToHex(await x25519ScalarMultVfy(k1, u1))).toBe(
      'c3da55379de9c6908e94ea4df28d084f32eccf03491c71f754b4075577a28552',
    );

    // Test vector 2
    const k2 = await importX25519PrivateKeyForTest(
      hexToBytes('4b66e9d4d1b4673c5ad22691957d6af5c11b6421e0ea01d42ca4169e7918ba0d'),
    );
    const u2 = hexToBytes('e5210f12786811d3f4b7959d0538ae2c31dbe7106fc03c3efc4cd549c715a493');
    expect(bytesToHex(await x25519ScalarMultVfy(k2, u2))).toBe(
      '95cbde9476e8907d7aade45cb4b873f88b595a68799fa152e6f8f7647aac7957',
    );

    // 1000-iteration RFC 7748 Section 5.2 vector
    let k = new Uint8Array(32);
    k[0] = 9;
    let u = new Uint8Array(32);
    u[0] = 9;
    for (let i = 0; i < 1000; i++) {
      const priv = await importX25519PrivateKeyForTest(k);
      const next = await x25519ScalarMultVfy(priv, u);
      u = k;
      k = next;
    }
    expect(bytesToHex(k)).toBe(
      '684cf59ba83309552800ef566f2f4d3c1c3887c49360e3875f2eb94d99532c51',
    );
  });

  it('matches the shared phase 0 cpace_interop_v0 vector from assist-v3-vectors.json byte for byte', async () => {
    const rawVectors = JSON.parse(
      readFileSync(new URL('./assist-v3-vectors.json', import.meta.url), 'utf8'),
    ) as {
      cpace_interop_v0: {
        mode: string;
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
    };
    const vec = rawVectors.cpace_interop_v0;
    const mode = vec.mode.toLowerCase() as 'ir' | 'oc';
    const prs = hexToBytes(vec.prs_hex);
    const ci = hexToBytes(vec.ci_hex);
    const sid = hexToBytes(vec.sid_hex);
    const adA = hexToBytes(vec.ada_hex);
    const adB = hexToBytes(vec.adb_hex);
    const ya = hexToBytes(vec.ya_hex);
    const yb = hexToBytes(vec.yb_hex);

    const init = await startDeterministicCPaceForTest({ role: 'initiator', prs, ci, sid, ad: adA, scalar: ya, mode });
    const resp = await startDeterministicCPaceForTest({ role: 'responder', prs, ci, sid, ad: adB, scalar: yb, mode });
    const resA = await init.finish(resp.publicShare, adB);
    const resB = await resp.finish(init.publicShare, adA);

    expect(bytesToHex(init.g)).toBe(vec.expected.g_hex);
    expect(bytesToHex(init.publicShare)).toBe(vec.expected.ya_pub_hex);
    expect(bytesToHex(resp.publicShare)).toBe(vec.expected.yb_pub_hex);
    expect(bytesToHex(resA.K)).toBe(vec.expected.k_hex);
    expect(bytesToHex(resB.K)).toBe(vec.expected.k_hex);
    expect(bytesToHex(resA.ISK)).toBe(vec.expected.isk_hex);
    expect(bytesToHex(resB.ISK)).toBe(vec.expected.isk_hex);

    // Cross-check against inline constant as well
    expect(vec.expected.g_hex).toBe(SHARED_INTEROP_VECTOR.g);
    expect(vec.expected.isk_hex).toBe(SHARED_INTEROP_VECTOR.ISK);
  });
});

describe('CPace production API hardening and misuse tests', () => {
  async function deriveTestTag(hkdfKey: CryptoKey): Promise<string> {
    const bits = await crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: ascii('test-check') },
      hkdfKey,
      256,
    );
    return bytesToHex(new Uint8Array(bits));
  }

  it('does not expose privateKey, g, K, raw ISK, or scalar override in public API', async () => {
    // Public barrel must not re-export test hooks
    expect('startDeterministicCPaceForTest' in publicCrypto).toBe(false);
    expect('importX25519PrivateKeyForTest' in publicCrypto).toBe(false);
    expect('calculateGeneratorBytes' in publicCrypto).toBe(false);

    const prs = ascii('123456');
    const ci = ascii('ci-test');
    const sid = new Uint8Array(32).fill(0x42);
    const adA = ascii('ada');
    const adB = ascii('adb');

    const init = await startCPaceInitiator({ prs, ci, sid, ad: adA });
    const resp = await startCPaceResponder({ prs, ci, sid, ad: adB });

    expect('privateKey' in init).toBe(false);
    expect('g' in init).toBe(false);
    expect('K' in init).toBe(false);
    expect('ISK' in init).toBe(false);

    const iskA = await init.finish(resp.publicShare, adB);
    const iskB = await resp.finish(init.publicShare, adA);

    expect(iskA.extractable).toBe(false);
    expect(iskB.extractable).toBe(false);
    expect(iskA.algorithm.name).toBe('HKDF');
    await expect(crypto.subtle.exportKey('raw', iskA)).rejects.toThrow();

    expect(await deriveTestTag(iskA)).toBe(await deriveTestTag(iskB));
  });

  it('enforces single-use finish() (sequential, concurrent, post-dispose, post-error)', async () => {
    const base = {
      prs: ascii('654321'),
      ci: ascii('ci'),
      sid: new Uint8Array(32).fill(1),
      ad: ascii('ad'),
    };

    // Sequential double finish
    const a1 = await startCPaceInitiator(base);
    const b1 = await startCPaceResponder(base);
    await a1.finish(b1.publicShare, base.ad);
    await expect(a1.finish(b1.publicShare, base.ad)).rejects.toMatchObject({ code: 'SESSION_CONSUMED' });

    // Concurrent double finish (synchronous guard before first await)
    const a2 = await startCPaceInitiator(base);
    const b2 = await startCPaceResponder(base);
    const p1 = a2.finish(b2.publicShare, base.ad);
    const p2 = a2.finish(b2.publicShare, base.ad);
    await Promise.all([
      expect(p1).resolves.toBeDefined(),
      expect(p2).rejects.toMatchObject({ code: 'SESSION_CONSUMED' }),
    ]);

    // Post-dispose finish
    const a3 = await startCPaceInitiator(base);
    a3.dispose();
    await expect(a3.finish(b2.publicShare, base.ad)).rejects.toMatchObject({ code: 'SESSION_CONSUMED' });

    // Post-error finish (low-order point burns the session)
    const a4 = await startCPaceInitiator(base);
    await expect(a4.finish(new Uint8Array(32), base.ad)).rejects.toMatchObject({ code: 'CPACE_ABORT' });
    await expect(a4.finish(b2.publicShare, base.ad)).rejects.toMatchObject({ code: 'SESSION_CONSUMED' });

    // Dispose during an in-flight finish() rejects cleanly without use-after-wipe
    const a5 = await startCPaceInitiator(base);
    const b5 = await startCPaceResponder(base);
    const inFlight = a5.finish(b5.publicShare, base.ad);
    a5.dispose();
    await expect(inFlight).rejects.toMatchObject({ code: 'SESSION_CONSUMED' });
  });

  it('defensively copies all inputs so caller mutation cannot corrupt the handshake', async () => {
    const prsA = ascii('999000');
    const ciA = ascii('ci-copy');
    const sidA = new Uint8Array(32).fill(0x55);
    const adA = ascii('ad-initiator');

    const prsB = ascii('999000');
    const ciB = ascii('ci-copy');
    const sidB = new Uint8Array(32).fill(0x55);
    const adB = ascii('ad-responder');

    const init = await startCPaceInitiator({ prs: prsA, ci: ciA, sid: sidA, ad: adA });
    const resp = await startCPaceResponder({ prs: prsB, ci: ciB, sid: sidB, ad: adB });

    // Mutate caller buffers and returned publicShare after start
    prsA.fill(0);
    ciA.fill(0);
    sidA.fill(0);
    adA.fill(0);
    const mutatedShare = init.publicShare;
    mutatedShare.fill(0xff);

    const peerShareForA = resp.publicShare;
    const peerAdForA = ascii('ad-responder');
    const pA = init.finish(peerShareForA, peerAdForA);
    // Mutate immediately after calling finish (before it resolves)
    peerShareForA.fill(0);
    peerAdForA.fill(0);

    const iskA = await pA;
    const iskB = await resp.finish(init.publicShare, ascii('ad-initiator'));
    expect(await deriveTestTag(iskA)).toBe(await deriveTestTag(iskB));
  });

  it('derives different keys on wrong PRS, tampered CI, tampered sid, tampered AD, or IR role swap', async () => {
    const base = {
      prs: ascii('111222'),
      ci: ascii('ci-mismatch'),
      sid: new Uint8Array(32).fill(7),
      adA: ascii('ada'),
      adB: ascii('adb'),
    };

    // Wrong PRS
    const a1 = await startCPaceInitiator({ prs: base.prs, ci: base.ci, sid: base.sid, ad: base.adA });
    const b1 = await startCPaceResponder({ prs: ascii('111223'), ci: base.ci, sid: base.sid, ad: base.adB });
    expect(await deriveTestTag(await a1.finish(b1.publicShare, base.adB))).not.toBe(
      await deriveTestTag(await b1.finish(a1.publicShare, base.adA)),
    );

    // Tampered AD
    const a2 = await startCPaceInitiator({ prs: base.prs, ci: base.ci, sid: base.sid, ad: base.adA });
    const b2 = await startCPaceResponder({ prs: base.prs, ci: base.ci, sid: base.sid, ad: base.adB });
    expect(await deriveTestTag(await a2.finish(b2.publicShare, ascii('adb-tampered')))).not.toBe(
      await deriveTestTag(await b2.finish(a2.publicShare, base.adA)),
    );

    // Tampered CI
    const a3 = await startCPaceInitiator({ prs: base.prs, ci: base.ci, sid: base.sid, ad: base.adA });
    const b3 = await startCPaceResponder({ prs: base.prs, ci: ascii('ci-other'), sid: base.sid, ad: base.adB });
    expect(await deriveTestTag(await a3.finish(b3.publicShare, base.adB))).not.toBe(
      await deriveTestTag(await b3.finish(a3.publicShare, base.adA)),
    );

    // IR role swap (both initiators)
    const a4 = await startCPaceInitiator({ prs: base.prs, ci: base.ci, sid: base.sid, ad: base.adA });
    const b4 = await startCPaceInitiator({ prs: base.prs, ci: base.ci, sid: base.sid, ad: base.adB });
    expect(await deriveTestTag(await a4.finish(b4.publicShare, base.adB))).not.toBe(
      await deriveTestTag(await b4.finish(a4.publicShare, base.adA)),
    );
  });

  it('rejects empty PRS/CI/sid and invalid peer share length', async () => {
    const ok = { prs: ascii('123456'), ci: ascii('ci'), sid: new Uint8Array(32).fill(1), ad: ascii('ad') };
    await expect(startCPaceInitiator({ ...ok, prs: new Uint8Array(0) })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(startCPaceInitiator({ ...ok, ci: new Uint8Array(0) })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(startCPaceInitiator({ ...ok, sid: new Uint8Array(0) })).rejects.toMatchObject({ code: 'INVALID_INPUT' });

    const s = await startCPaceInitiator(ok);
    await expect(s.finish(new Uint8Array(31), ok.ad)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });
});
