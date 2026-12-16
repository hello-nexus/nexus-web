// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { computeTabCode } from '../crypto/transcript';
import {
  ascii,
  base64UrlToBytes,
  bytesToBase64Url,
  concatBytes,
  lv16,
  lv8,
  u64Be,
  utf8,
} from '../shared/encoding';
import {
  ASSIST_DOMAIN_SEPARATORS,
  verifyP256IeeeP1363,
  type AssistEnvelopeDomainSeparator,
} from '../shared/envelope';
import {
  createMemoryWatermarkStore,
  verifyBrandDirectoryEnvelope,
} from '../shared/directory';
import {
  buildBindPollSigMessage,
  buildClaimRedeemSigMessage,
  buildConsoleBindSigMessage,
  buildConsoleEndSigMessage,
  buildLeaseRenewSigMessage,
  generateConsoleKey,
} from './consoleCrypto';
import {
  createConsoleApiClient,
  verifyRedemptionResponse,
  type ConsoleRedeemResponse,
} from './consoleApi';
import { buildConsoleHandoffContext } from './sessionHandoff';

async function generateTestKeyPair() {
  const kp = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify'],
  );
  const spkiDer = new Uint8Array(await crypto.subtle.exportKey('spki', kp.publicKey));
  return { ...kp, spkiDer, spkiB64: bytesToBase64Url(spkiDer) };
}

async function signEnvelope(
  privateKey: CryptoKey,
  kid: string,
  domainSep: AssistEnvelopeDomainSeparator,
  payload: Record<string, unknown>,
): Promise<string> {
  const kidLv = lv8(ascii(kid));
  const payloadLv = lv16(utf8(JSON.stringify(payload)));
  const sigInput = concatBytes(ascii(domainSep), kidLv, payloadLv);
  const sig = new Uint8Array(
    await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, sigInput),
  );
  return bytesToBase64Url(concatBytes(kidLv, payloadLv, sig));
}

describe('Console K_con, PoP signatures, cookieless API, and redemption verification', () => {
  it('generates non-extractable ECDSA P-256 K_con with canonical 91-byte SPKI DER', async () => {
    const kCon = await generateConsoleKey();
    expect(kCon.isPrivateKeyExtractable).toBe(false);
    expect(kCon.spkiDer.length).toBe(91);
    expect(kCon.fpBytes.length).toBe(32);
    expect(kCon.fpHex).toMatch(/^[0-9a-f]{64}$/);
    expect('privateKey' in kCon).toBe(false);
  });

  it('builds and verifies all 5 spec PoP preimages (bind, poll, redeem, lease renew, console end)', async () => {
    const kCon = await generateConsoleKey();
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const bindId = 'dGVzdC1iaW5kLWlkLTEyMzQ';
    const redeemCode = 'redeem-code-secret-123';
    const sessionId = '550e8400-e29b-41d4-a716-446655440000';

    const cases: Array<{ name: string; msg: Uint8Array<ArrayBuffer>; expected: Uint8Array<ArrayBuffer> }> = [
      {
        name: 'claimBind',
        msg: buildConsoleBindSigMessage({ claimBindNonce: challenge, consoleKeyFpBytes: kCon.fpBytes }),
        expected: concatBytes(ascii('nexus-assist-claim-bind-v3'), challenge, kCon.fpBytes),
      },
      {
        name: 'bindPoll',
        msg: buildBindPollSigMessage({ bindId, pollChallenge: challenge, consoleKeyFpBytes: kCon.fpBytes }),
        expected: concatBytes(ascii('nexus-assist-bind-poll-v3'), lv16(utf8(bindId)), challenge, kCon.fpBytes),
      },
      {
        name: 'claimRedeem',
        msg: buildClaimRedeemSigMessage({
          bindId,
          claimRedeemCode: redeemCode,
          redeemChallenge: challenge,
          consoleKeyFpBytes: kCon.fpBytes,
        }),
        expected: concatBytes(
          ascii('nexus-assist-claim-redeem-v3'),
          lv16(utf8(bindId)),
          lv16(utf8(redeemCode)),
          challenge,
          kCon.fpBytes,
        ),
      },
      {
        name: 'leaseRenew',
        msg: buildLeaseRenewSigMessage({ sessionId, nextSeq: 2, renewChallenge: challenge }),
        expected: concatBytes(
          ascii('nexus-assist-lease-renew-v3'),
          lv16(ascii('POST')),
          lv16(utf8(`/assist/sessions/${sessionId}/lease/renew`)),
          lv16(utf8(sessionId)),
          u64Be(2),
          challenge,
        ),
      },
      {
        name: 'consoleEnd',
        msg: buildConsoleEndSigMessage({
          sessionId,
          consoleKeyFpBytes: kCon.fpBytes,
          endReason: 'rep_end',
          endChallenge: challenge,
        }),
        expected: concatBytes(
          ascii('nexus-assist-console-end-v3'),
          lv16(ascii('POST')),
          lv16(utf8(`/assist/sessions/${sessionId}/end/console`)),
          lv16(utf8(sessionId)),
          kCon.fpBytes,
          lv16(utf8('rep_end')),
          challenge,
        ),
      },
    ];

    for (const c of cases) {
      expect(Array.from(c.msg), c.name).toEqual(Array.from(c.expected));
      const sig = await kCon.sign(c.msg);
      expect(sig.length, c.name).toBe(64);
      expect(await verifyP256IeeeP1363(kCon.publicKey, c.expected, sig), c.name).toBe(true);
    }
  });

  it('sends credentials: omit on every console API call and signs lease renew and console end with K_con', async () => {
    const kCon = await generateConsoleKey();
    const sessionId = '550e8400-e29b-41d4-a716-446655440000';
    const bindId = 'dGVzdC1iaW5kLWlkLTEyMzQ';
    const bindNonce = bytesToBase64Url(new Uint8Array(32).fill(0x11));
    const pollChal = bytesToBase64Url(new Uint8Array(32).fill(0x22));
    const renewChal = bytesToBase64Url(new Uint8Array(32).fill(0x33));
    const endChal = bytesToBase64Url(new Uint8Array(32).fill(0x44));
    const expectedTabCode = await computeTabCode(bindId, kCon.fpBytes);

    const calls: Array<{ url: string; init?: RequestInit; body?: Record<string, unknown> }> = [];
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const url = String(input);
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
      calls.push({ url, init, body });

      if (url.endsWith('/assist/console/bind/challenge')) {
        return new Response(JSON.stringify({ claim_bind_nonce: bindNonce, expires_at: 9999999999 }), { status: 200 });
      }
      if (url.endsWith('/assist/console/bind')) {
        const sig = base64UrlToBytes(String(body?.bind_sig));
        const msg = buildConsoleBindSigMessage({
          claimBindNonce: base64UrlToBytes(bindNonce),
          consoleKeyFpBytes: kCon.fpBytes,
        });
        expect(await verifyP256IeeeP1363(kCon.publicKey, msg, sig)).toBe(true);
        return new Response(
          JSON.stringify({
            bind_id: bindId,
            console_key_fp: kCon.fpHex,
            tab_code: expectedTabCode,
            poll_challenge: pollChal,
            expires_at: 9999999999,
          }),
          { status: 201 },
        );
      }
      if (url.endsWith(`/assist/sessions/${sessionId}/lease/renew`)) {
        const sig = base64UrlToBytes(String(body?.renew_sig));
        const msg = buildLeaseRenewSigMessage({
          sessionId,
          nextSeq: 2,
          renewChallenge: base64UrlToBytes(renewChal),
        });
        expect(await verifyP256IeeeP1363(kCon.publicKey, msg, sig)).toBe(true);
        return new Response(
          JSON.stringify({
            lease: 'dummy',
            seq: 2,
            iat: 1000,
            exp: 1180,
            max_session_exp: 4600,
            server_time: 1000,
            next_renew_challenge: renewChal,
          }),
          { status: 200 },
        );
      }
      if (url.endsWith(`/assist/sessions/${sessionId}/end/console/challenge`)) {
        return new Response(JSON.stringify({ end_challenge: endChal, expires_at: 9999999999 }), { status: 200 });
      }
      if (url.endsWith(`/assist/sessions/${sessionId}/end/console`)) {
        const sig = base64UrlToBytes(String(body?.console_end_sig));
        const msg = buildConsoleEndSigMessage({
          sessionId,
          consoleKeyFpBytes: kCon.fpBytes,
          endReason: 'rep_end',
          endChallenge: base64UrlToBytes(endChal),
        });
        expect(await verifyP256IeeeP1363(kCon.publicKey, msg, sig)).toBe(true);
        return new Response(JSON.stringify({ status: 'ended' }), { status: 200 });
      }
      return new Response('not found', { status: 404 });
    });

    const client = createConsoleApiClient({
      baseUrl: 'https://api.hellonexus.com',
      fetchImpl: fetchMock,
    });

    const reg = await client.registerBind(kCon);
    expect(reg.tab_code).toBe(expectedTabCode);

    const renewed = await client.renewLease(kCon, sessionId, 2, renewChal);
    expect(renewed.seq).toBe(2);

    const ended = await client.endSession(kCon, sessionId, 'rep_end');
    expect(ended.status).toBe('ended');

    // Every single call MUST have credentials: 'omit' and cache: 'no-store'.
    for (const call of calls) {
      expect(call.init?.credentials).toBe('omit');
      expect(call.init?.cache).toBe('no-store');
    }
  });

  it('verifies redemption response field-by-field and wires verified handoff into CPace', async () => {
    const dirKey = await generateTestKeyPair();
    const apiKey = await generateTestKeyPair();
    const kCon = await generateConsoleKey();
    const now = 1_760_000_000;
    const sessionId = '550e8400-e29b-41d4-a716-446655440000';
    const deviceKeyFp = '4cc8a582d64b22444fba51f6df20c5717dd7b98750450baeda8f49da3a85ad6d';
    const webCommit = '0123456789abcdef0123456789abcdef01234567';

    const dirEnv = await signEnvelope(dirKey.privateKey, 'dir-1', ASSIST_DOMAIN_SEPARATORS.brandDir, {
      version: 10,
      issued_at: now - 60,
      expires_at: now + 86_400,
      global_kill_switch: false,
      relay_allowlist: ['wss://relay.hellonexus.com/ws/support'],
      api_keys: [
        {
          kid: 'api-1',
          spki_der: apiKey.spkiB64,
          not_before: now - 3600,
          not_after: now + 86_400,
          purposes: ['rep_cred', 'lease'],
        },
      ],
      revoked_api_kids: [],
      console_bundles: {
        min_security_version: 2,
        allowed_bundles: [
          {
            web_commit: webCommit,
            security_version: 3,
            bundle_integrity_digest: 'sha384-valid',
          },
        ],
        revoked_web_commits: [],
      },
      brands: [
        {
          brand_id: 'ibuypower',
          brand_name: 'iBUYPOWER',
          status: 'active',
          entry_point_app_ids: ['com.ibuypower.control'],
          pc_proof: { min_level: 1, smbios_manufacturers: ['iBUYPOWER'], attestation_pubkeys: [] },
          session_policy: { default_duration_min: 60, max_duration_min: 120, allowed_change_groups: [] },
        },
      ],
    });
    const { directory } = await verifyBrandDirectoryEnvelope(dirEnv, {
      pinnedDirKeys: { 'dir-1': dirKey.spkiB64 },
      pinnedMinVersion: 1,
      nowSec: now,
      watermarkStore: createMemoryWatermarkStore(),
    });

    const repCredEnv = await signEnvelope(apiKey.privateKey, 'api-1', ASSIST_DOMAIN_SEPARATORS.repCred, {
      v: 3,
      session_id: sessionId,
      brand_id: 'ibuypower',
      brand_name: 'iBUYPOWER',
      rep_id: 'rep-123',
      rep_display_name: 'Alex',
      device_key_fp: deviceKeyFp,
      console_key_fp: kCon.fpHex,
      web_commit: webCommit,
      iat: now,
      exp: now + 180,
    });
    const leaseEnv = await signEnvelope(apiKey.privateKey, 'api-1', ASSIST_DOMAIN_SEPARATORS.lease, {
      v: 3,
      session_id: sessionId,
      brand_id: 'ibuypower',
      rep_id: 'rep-123',
      device_key_fp: deviceKeyFp,
      console_key_fp: kCon.fpHex,
      rid_rest: 'rid-rest-1',
      rid_live: 'rid-live-1',
      seq: 1,
      iat: now,
      exp: now + 180,
      max_session_exp: now + 3600,
    });

    const redeemResp: ConsoleRedeemResponse = {
      rep_credential: repCredEnv,
      lease: leaseEnv,
      session_id: sessionId,
      brand_id: 'ibuypower',
      locator_4: '4821',
      device_key_fp: deviceKeyFp,
      console_key_fp: kCon.fpHex,
      rid_rest: 'rid-rest-1',
      rid_live: 'rid-live-1',
      relay_url: 'wss://relay.hellonexus.com/ws/support',
      web_commit: webCommit,
      reported_model: 'Y70 Touch',
      proof_level: 1,
      server_time: now,
      next_renew_challenge: bytesToBase64Url(new Uint8Array(32).fill(0x55)),
    };

    const verified = await verifyRedemptionResponse({
      response: redeemResp,
      kCon,
      directory,
      monoReqStartSec: 100,
      monoReqEndSec: 101,
      nowMonoSec: 101,
    });
    expect(verified.brandName).toBe('iBUYPOWER');
    expect(verified.reportedModelSanitized).toBe('Y70 Touch');

    // Feed 6 secret digits into CPace responder via typed handoff interface
    const handoff = buildConsoleHandoffContext({
      verified,
      kCon,
      directory,
      api: createConsoleApiClient(),
    });
    const sid = crypto.getRandomValues(new Uint8Array(32));
    const cpaceSession = await handoff.startCPaceHandshake('907315', sid);
    expect(cpaceSession.publicShare.length).toBe(32);

    // Reject unallowlisted relay_url and excessive RTT
    await expect(
      verifyRedemptionResponse({
        response: { ...redeemResp, relay_url: 'wss://evil.example/ws/support' },
        kCon,
        directory,
        monoReqStartSec: 100,
        monoReqEndSec: 101,
        nowMonoSec: 101,
      }),
    ).rejects.toThrow(/relay_allowlist/);

    await expect(
      verifyRedemptionResponse({
        response: redeemResp,
        kCon,
        directory,
        monoReqStartSec: 100,
        monoReqEndSec: 120,
        nowMonoSec: 120,
      }),
    ).rejects.toThrow(/RTT out of bounds/);
  });
});
