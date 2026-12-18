import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { chromium, firefox, webkit } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const harnessSource = `
import {
  AEAD_OVERHEAD_BYTES,
  AssistAeadChannel,
  AssistDir,
  AssistLeg,
  ascii,
  bytesToHex,
  buildChannelId,
  buildInitiatorAd,
  buildResponderAd,
  computeKeyConfirmationA,
  computeKeyConfirmationB,
  computeResumptionInitMac,
  computeResumptionKeyConfirmationA,
  computeResumptionKeyConfirmationB,
  computeResumptionTranscriptHash,
  computeTranscriptHash,
  concatBytes,
  deriveInitialSessionKeys,
  hexToBytes,
  probeX25519Support,
  startCPaceInitiator,
  startCPaceResponder,
  startResumptionEphemeral,
  verifyKeyConfirmationA,
  verifyKeyConfirmationB,
  verifyResumptionInitMac,
  verifyResumptionKeyConfirmationA,
  verifyResumptionKeyConfirmationB,
  x25519ScalarMultVfy,
} from './src/assist/crypto/index.ts';
import {
  computeSidOutputForTest,
  elligator2Curve25519Bytes,
  generatorString,
  importX25519PrivateKeyForTest,
  startDeterministicCPaceForTest,
  transcriptIr,
  transcriptOc,
} from './src/assist/crypto/testing.ts';

async function runSuite() {
  let passed = 0;
  let failed = 0;
  const failures = [];

  async function check(name, fn) {
    try {
      await fn();
      passed++;
    } catch (err) {
      failed++;
      failures.push(name + ': ' + (err && err.stack ? err.stack : String(err)));
    }
  }

  function eq(actual, expected, msg) {
    if (actual !== expected) {
      throw new Error((msg || 'mismatch') + ': got ' + actual + ', expected ' + expected);
    }
  }

  async function rejects(promise, msg) {
    let threw = false;
    try {
      await promise;
    } catch {
      threw = true;
    }
    if (!threw) throw new Error((msg || 'expected rejection') + ': resolved');
  }

  await check('probeX25519Support', async () => {
    eq(await probeX25519Support(), true, 'X25519 probe');
  });

  await check('draft-21 B.1.1-B.1.7 (IR + OC)', async () => {
    const prs = hexToBytes('50617373776f7264');
    const ci = hexToBytes('0b415f696e69746961746f720b425f726573706f6e646572');
    const sid = hexToBytes('7e4b4791d6a8ef019b936c79fb7f2c57');
    const adA = hexToBytes('414461');
    const adB = hexToBytes('414462');
    const ya = hexToBytes('21b4f4bd9e64ed355c3eb676a28ebedaf6d8f17bdc365995b319097153044080');
    const yb = hexToBytes('848b0779ff415f0af4ea14df9dd1d3c29ac41d836c7808896c4eba19c51ac40a');

    eq(
      bytesToHex(generatorString(ascii('CPace255'), prs, ci, sid, 128)),
      '0843506163653235350850617373776f72646d' + '00'.repeat(109) + '180b415f696e69746961746f720b425f726573706f6e646572107e4b4791d6a8ef019b936c79fb7f2c57',
      'genStr',
    );
    const a = await startDeterministicCPaceForTest({ role: 'initiator', prs, ci, sid, ad: adA, scalar: ya, mode: 'ir' });
    const b = await startDeterministicCPaceForTest({ role: 'responder', prs, ci, sid, ad: adB, scalar: yb, mode: 'ir' });
    eq(bytesToHex(a.g), 'd04bf6d41f6a289632a2e929fa29bebd51092512a7829fdde7d314b62f05a73f', 'g');
    eq(bytesToHex(a.publicShare), '1d13c89278cdadd826f6d8d7f887701430f8380ddc17611cdd6dc989ce0c9f32', 'Ya');
    eq(bytesToHex(b.publicShare), '248cccf6d5cdc3646f0ad593f9e6cef4e69d4945f8372e623512ecea32185623', 'Yb');
    const ra = await a.finish(b.publicShare, adB);
    const rb = await b.finish(a.publicShare, adA);
    eq(bytesToHex(ra.K), '5b067effbdc0b2a0e1d907b21ebb25cfedb96a852179a847c37e43ee71322c6b', 'K');
    eq(bytesToHex(ra.ISK), '6e19b875f7a561d6b3ca3dbb9ef42ac55de3e717881018204b8922b4d5e53bb2aa82c300bea7b65d2b671da71922ddf6472301b79bc270adfa8bf413285f2263', 'ISK_IR');
    eq(bytesToHex(rb.ISK), bytesToHex(ra.ISK), 'ISK_IR match');
    eq(
      bytesToHex(transcriptIr(a.publicShare, adA, b.publicShare, adB)),
      '201d13c89278cdadd826f6d8d7f887701430f8380ddc17611cdd6dc989ce0c9f320341446120248cccf6d5cdc3646f0ad593f9e6cef4e69d4945f8372e623512ecea3218562303414462',
      'transcriptIr',
    );
    eq(
      bytesToHex(transcriptOc(a.publicShare, adA, b.publicShare, adB)),
      '6f6320248cccf6d5cdc3646f0ad593f9e6cef4e69d4945f8372e623512ecea3218562303414462201d13c89278cdadd826f6d8d7f887701430f8380ddc17611cdd6dc989ce0c9f3203414461',
      'transcriptOc',
    );
    eq(
      bytesToHex(await computeSidOutputForTest(a.publicShare, adA, b.publicShare, adB, 'ir')),
      'cbc73f62589bbc96ab6a95ec2363df621e93bc3b0cea83ba6b9571d005fa8f5d2d08f7165622777fa484c02a9e6b20a84ee2dbebae8c53be757dcfc0eebdeb5f',
      'sidOutIr',
    );
  });

  await check('draft-21 B.1.10 (u0..ub + high-bit low-order + p+9/p+18)', async () => {
    const priv = await importX25519PrivateKeyForTest(
      hexToBytes('af46e36bf0527c9d3b16154b82465edd62144c0ac1fc5a18506a2244ba449aff'),
    );
    const cases = [
      ['u0', '0000000000000000000000000000000000000000000000000000000000000000', null],
      ['u1', '0100000000000000000000000000000000000000000000000000000000000000', null],
      ['u2', 'ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f', null],
      ['u3', 'e0eb7a7c3b41b8ae1656e3faf19fc46ada098deb9c32b1fd866205165f49b800', null],
      ['u4', '5f9c95bca3508c24b1d0b1559c83ef5b04445cc4581c8e86d8224eddd09f1157', null],
      ['u5', 'edffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f', null],
      ['u6', 'daffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff', 'd8e2c776bbacd510d09fd9278b7edcd25fc5ae9adfba3b6e040e8d3b71b21806'],
      ['u7', 'eeffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f', null],
      ['u8', 'dbffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff', 'c85c655ebe8be44ba9c0ffde69f2fe10194458d137f09bbff725ce58803cdb38'],
      ['u9', 'd9ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff', 'db64dafa9b8fdd136914e61461935fe92aa372cb056314e1231bc4ec12417456'],
      ['ua', 'cdeb7a7c3b41b8ae1656e3faf19fc46ada098deb9c32b1fd866205165f49b880', 'e062dcd5376d58297be2618c7498f55baa07d7e03184e8aada20bca28888bf7a'],
      ['ub', '4c9c95bca3508c24b1d0b1559c83ef5b04445cc4581c8e86d8224eddd09f11d7', '993c6ad11c4c29da9a56f7691fd0ff8d732e49de6250b6c2e80003ff4629a175'],
    ];
    for (const [label, uHex, expected] of cases) {
      const u = hexToBytes(uHex);
      if (expected === null) {
        await rejects(x25519ScalarMultVfy(priv, u), label);
      } else {
        eq(bytesToHex(await x25519ScalarMultVfy(priv, u)), expected, label);
      }
    }
    // Bit-255-set low-order
    for (const uHex of [
      '0000000000000000000000000000000000000000000000000000000000000080',
      '0100000000000000000000000000000000000000000000000000000000000080',
      'edffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff',
      'eeffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff',
    ]) {
      await rejects(x25519ScalarMultVfy(priv, hexToBytes(uHex)), 'high-bit low-order');
    }
    // Non-canonical p+9 and p+18
    const c9 = new Uint8Array(32); c9[0] = 9;
    const p9 = hexToBytes('f6ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f');
    eq(bytesToHex(await x25519ScalarMultVfy(priv, p9)), bytesToHex(await x25519ScalarMultVfy(priv, c9)), 'p+9');
    const c18 = new Uint8Array(32); c18[0] = 18;
    const p18 = hexToBytes('ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f');
    eq(bytesToHex(await x25519ScalarMultVfy(priv, p18)), bytesToHex(await x25519ScalarMultVfy(priv, c18)), 'p+18');
  });

  await check('shared phase 0 interop-out.json vector', async () => {
    const prs = ascii('907315');
    const ci = ascii('nexus-assist-spike-v0');
    const sid = hexToBytes('000102030405060708090a0b0c0d0e0f');
    const adA = ascii('A');
    const adB = ascii('B');
    const ya = new Uint8Array(32).fill(0x11);
    const yb = new Uint8Array(32).fill(0x22);
    const a = await startDeterministicCPaceForTest({ role: 'initiator', prs, ci, sid, ad: adA, scalar: ya });
    const b = await startDeterministicCPaceForTest({ role: 'responder', prs, ci, sid, ad: adB, scalar: yb });
    const ra = await a.finish(b.publicShare, adB);
    eq(bytesToHex(a.g), '734a6682dd7e6017c2abebad28b29d970509d2ce19a9465b3ef3a4ffa953b72d', 'g');
    eq(bytesToHex(a.publicShare), '86937ce154c453685eb4fb629a93eec5547fc4e83a69e9cfd59445b91a728914', 'Ya');
    eq(bytesToHex(b.publicShare), 'ce3dd6a79e1635686283c60e3c5e23cbfff43c55a219244e92d469277b243a2b', 'Yb');
    eq(bytesToHex(ra.K), 'bdf9f6ee11df8c7b519990b538110dcd686da5e888424ee4c0a465150da22101', 'K');
    eq(bytesToHex(ra.ISK), 'fc33a8a712bbc3278d01aa4abdbce2b7604fd2f3ebec49bbd87b9dd29fe2a56f9cea7a6f115c76c78b525f5de47c85c81ac0324deb69aa6ccc89dbf243c2ce22', 'ISK');
  });

  await check('elligator2 zero and high-bit canonical check', async () => {
    const z = elligator2Curve25519Bytes(new Uint8Array(32));
    eq(z[31] & 0x80, 0, 'canonical bit 255');
    const hi = new Uint8Array(32); hi[31] = 0x80;
    eq(bytesToHex(elligator2Curve25519Bytes(hi)), bytesToHex(z), 'bit 255 ignored');
  });

  let elligatorTiming = null;
  await check('elligator2 coarse timing-variance smoke check (not a dudect proof)', async () => {
    // Coarse browser smoke check for gross branch/JIT timing regressions across
    // distinct input classes. Browser performance.now() is coarsened for Spectre
    // mitigation, so this is NOT a formal constant-time / dudect proof.
    const batchSize = 300;
    const rounds = 7;
    const boundarySeeds = [
      new Uint8Array(32),
      hexToBytes('0100000000000000000000000000000000000000000000000000000000000000'),
      hexToBytes('ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f'),
      hexToBytes('ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f'),
      new Uint8Array(32).fill(0xff),
    ];
    const fixedInputs = Array.from({ length: batchSize }, (_, i) => boundarySeeds[i % boundarySeeds.length]);
    const randomInputs = Array.from({ length: batchSize }, () => {
      const b = new Uint8Array(32);
      crypto.getRandomValues(b);
      return b;
    });

    // Warm up JIT before measuring
    let sink = 0;
    for (let i = 0; i < 200; i++) {
      sink ^= elligator2Curve25519Bytes(randomInputs[i % batchSize])[0];
    }

    const fixedTimes = [];
    const randomTimes = [];
    for (let r = 0; r < rounds; r++) {
      const t0 = performance.now();
      for (let i = 0; i < batchSize; i++) {
        sink ^= elligator2Curve25519Bytes(fixedInputs[i])[0];
      }
      fixedTimes.push(performance.now() - t0);

      const t1 = performance.now();
      for (let i = 0; i < batchSize; i++) {
        sink ^= elligator2Curve25519Bytes(randomInputs[i])[0];
      }
      randomTimes.push(performance.now() - t1);
    }

    const median = (arr) => {
      const sorted = arr.slice().sort((a, b) => a - b);
      return sorted[Math.floor(sorted.length / 2)];
    };
    const medFixedMs = median(fixedTimes);
    const medRandomMs = median(randomTimes);
    const ratio = Math.max(medFixedMs, medRandomMs) / Math.max(Math.min(medFixedMs, medRandomMs), 1.0);
    elligatorTiming = { medFixedMs, medRandomMs, ratio, sink };
    if (ratio > 3.0) {
      throw new Error(
        'Elligator 2 coarse timing ratio ' + ratio.toFixed(2) +
        ' exceeded smoke threshold 3.0 (fixed=' + medFixedMs.toFixed(2) +
        'ms, random=' + medRandomMs.toFixed(2) + 'ms)',
      );
    }
  });

  await check('full v3 CPace + key schedule + resumption + AEAD + non-extractable', async () => {
    const sessionId = '550e8400-e29b-41d4-a716-446655440000';
    const fpA = new Uint8Array(32).fill(0xa1);
    const fpB = new Uint8Array(32).fill(0xb2);
    const spki = new Uint8Array(91).fill(0x30);
    const hCred = new Uint8Array(32).fill(0xc3);
    const hLease = new Uint8Array(32).fill(0xd4);
    const sid = new Uint8Array(32).fill(0x77);
    const ci = buildChannelId({ brandId: 'ibuypower', locator4: '4821', deviceKeyFp: fpA, consoleKeyFp: fpB });
    const adA = buildInitiatorAd({
      sessionId, brandId: 'ibuypower', deviceKeyFp: fpA, deviceKeySpkiDer: spki,
      consoleKeyFp: fpB, serviceVersion: '2.4.0', webCommit: '0'.repeat(40), repCredHash: hCred, leaseHash: hLease,
    });
    const adB = buildResponderAd({
      sessionId, brandId: 'ibuypower', deviceKeyFp: fpA, consoleKeyFp: fpB,
      webCommit: '0'.repeat(40), repCredHash: hCred, leaseHash: hLease,
    });

    const pc = await startCPaceInitiator({ prs: ascii('907315'), ci, sid, ad: adA });
    const con = await startCPaceResponder({ prs: ascii('907315'), ci, sid, ad: adB });
    const tHash = await computeTranscriptHash({ ci, sid, ya: pc.publicShare, adA, yb: con.publicShare, adB });
    const iskPc = await pc.finish(con.publicShare, adB);
    const iskCon = await con.finish(pc.publicShare, adA);
    eq(iskCon.extractable, false, 'isk non-extractable');
    await rejects(pc.finish(con.publicShare, adB), 'single-use finish');

    const kPc = await deriveInitialSessionKeys(iskPc, tHash);
    const kCon = await deriveInitialSessionKeys(iskCon, tHash);
    eq(kCon.restC2h.extractable, false, 'aes non-extractable');
    eq(kCon.kcKeyB.extractable, false, 'hmac non-extractable');
    eq(kCon.resumptionSecret.extractable, false, 'resumption non-extractable');

    const kcB = await computeKeyConfirmationB(kCon.kcKeyB, tHash);
    const kcA = await computeKeyConfirmationA(kPc.kcKeyA, tHash);
    eq(await verifyKeyConfirmationB(kPc.kcKeyB, tHash, kcB), true, 'KC_B');
    eq(await verifyKeyConfirmationA(kCon.kcKeyA, tHash, kcA), true, 'KC_A');

    // AEAD round-trip + tamper freeze
    const chCon = new AssistAeadChannel({
      sessionId, leg: AssistLeg.REST, epoch: 0,
      sendDir: AssistDir.CLIENT_TO_HOST, recvDir: AssistDir.HOST_TO_CLIENT,
      sendKey: kCon.restC2h, recvKey: kCon.restH2c,
    });
    const chPc = new AssistAeadChannel({
      sessionId, leg: AssistLeg.REST, epoch: 0,
      sendDir: AssistDir.HOST_TO_CLIENT, recvDir: AssistDir.CLIENT_TO_HOST,
      sendKey: kPc.restH2c, recvKey: kPc.restC2h,
    });
    const f0 = await chCon.seal(ascii('hello'));
    eq(f0.length, AEAD_OVERHEAD_BYTES + 5, 'frame len');
    eq(bytesToHex(await chPc.open(f0)), bytesToHex(ascii('hello')), 'open');
    await rejects(chPc.open(f0), 'replay rejected');
    eq(chPc.isFrozen, true, 'frozen after replay');

    // Epoch 1 resumption
    const eCon = await startResumptionEphemeral();
    const ePc = await startResumptionEphemeral();
    const cN = new Uint8Array(16).fill(1);
    const sN = new Uint8Array(16).fill(2);
    const macParams = { sessionId, epoch: 1, cNonce: cN, clientEphemeralPub: eCon.publicKey, leaseHash: hLease };
    const mac = await computeResumptionInitMac(kCon.resumeAuthKey, macParams);
    eq(await verifyResumptionInitMac(kPc.resumeAuthKey, mac, macParams), true, 'MAC_R1');
    const rHash = await computeResumptionTranscriptHash({
      sessionId, epoch: 1, tHash, cNonce: cN, sNonce: sN,
      clientEphemeralPub: eCon.publicKey, serverEphemeralPub: ePc.publicKey, leaseHash: hLease,
    });
    const kCon1 = await eCon.deriveKeys(kCon.resumptionSecret, ePc.publicKey, rHash);
    const kPc1 = await ePc.deriveKeys(kPc.resumptionSecret, eCon.publicKey, rHash);
    const kcA1 = await computeResumptionKeyConfirmationA(kPc1.kcKeyA, rHash);
    const kcB1 = await computeResumptionKeyConfirmationB(kCon1.kcKeyB, rHash);
    eq(await verifyResumptionKeyConfirmationA(kCon1.kcKeyA, rHash, kcA1), true, 'KC_A_1');
    eq(await verifyResumptionKeyConfirmationB(kPc1.kcKeyB, rHash, kcB1), true, 'KC_B_1');
  });

  return { passed, failed, failures, elligatorTiming };
}

runSuite().then((res) => {
  window.__ASSIST_CRYPTO_RESULT__ = res;
}).catch((err) => {
  window.__ASSIST_CRYPTO_RESULT__ = { passed: 0, failed: 1, failures: [String(err)] };
});
`;

const buildRes = await esbuild.build({
  stdin: {
    contents: harnessSource,
    resolveDir: rootDir,
    loader: 'ts',
  },
  bundle: true,
  format: 'esm',
  target: 'es2023',
  write: false,
});

const bundleCode = buildRes.outputFiles[0].text;
const html = `<!doctype html><html><body><script type="module">${bundleCode}</script></body></html>`;

const server = http.createServer((_req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const addr = server.address();
const port = typeof addr === 'object' && addr ? addr.port : 0;
const url = `http://localhost:${port}/`;

const engines = [
  { name: 'chromium', launcher: chromium },
  { name: 'firefox', launcher: firefox },
  { name: 'webkit', launcher: webkit },
];

let anyFailed = false;
try {
  for (const { name, launcher } of engines) {
    const browser = await launcher.launch();
    try {
      const page = await browser.newPage();
      await page.goto(url);
      await page.waitForFunction(() => Boolean(window.__ASSIST_CRYPTO_RESULT__), { timeout: 30_000 });
      const res = await page.evaluate(() => window.__ASSIST_CRYPTO_RESULT__);
      const timing = res.elligatorTiming
        ? ` [elligator2 smoke: fixed=${res.elligatorTiming.medFixedMs.toFixed(2)}ms random=${res.elligatorTiming.medRandomMs.toFixed(2)}ms ratio=${res.elligatorTiming.ratio.toFixed(2)}]`
        : '';
      console.log(`${name} (${browser.version()}): ${res.passed} passed, ${res.failed} failed${timing}`);
      if (res.failed > 0) {
        anyFailed = true;
        for (const f of res.failures) {
          console.error(`  [${name}] FAIL: ${f}`);
        }
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  server.close();
}

if (anyFailed) process.exit(1);
