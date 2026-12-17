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

const VALID_RID_REST = bytesToBase64Url(new Uint8Array(16).fill(0xa1));
const VALID_RID_LIVE = bytesToBase64Url(new Uint8Array(16).fill(0xb2));

describe('Console K_con, PoP signatures, cookieless API, and redemption verification', () => {
  it('generates non-extractable ECDSA P-256 K_con with canonical 91-byte SPKI DER and passes extractable: false', async () => {
    const genSpy = vi.spyOn(crypto.subtle, 'generateKey');
    try {
      const kCon = await generateConsoleKey();
      expect(genSpy).toHaveBeenCalledWith(
        { name: 'ECDSA', namedCurve: 'P-256' },
        false,
        ['sign', 'verify'],
      );
      expect(kCon.isPrivateKeyExtractable).toBe(false);
      expect(kCon.spkiDer.length).toBe(91);
      expect(kCon.fpBytes.length).toBe(32);
      expect(kCon.fpHex).toMatch(/^[0-9a-f]{64}$/);
      expect('privateKey' in kCon).toBe(false);
    } finally {
      genSpy.mockRestore();
    }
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

  it('sends credentials: omit on every console API call and signs bind, poll, redeem, lease renew, and console end with K_con', async () => {
    const kCon = await generateConsoleKey();
    const sessionId = '550e8400-e29b-41d4-a716-446655440000';
    const bindId = 'dGVzdC1iaW5kLWlkLTEyMzQ';
    const redeemCode = 'redeem-secret-123';
    const bindNonce = bytesToBase64Url(new Uint8Array(32).fill(0x11));
    const pollChal = bytesToBase64Url(new Uint8Array(32).fill(0x22));
    const redeemChal = bytesToBase64Url(new Uint8Array(32).fill(0x31));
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
      if (url.endsWith(`/assist/console/bind/${bindId}/poll`)) {
        const sig = base64UrlToBytes(String(body?.poll_sig));
        const msg = buildBindPollSigMessage({
          bindId,
          pollChallenge: base64UrlToBytes(pollChal),
          consoleKeyFpBytes: kCon.fpBytes,
        });
        expect(await verifyP256IeeeP1363(kCon.publicKey, msg, sig)).toBe(true);
        return new Response(
          JSON.stringify({
            status: 'ready',
            claim_redeem_code: redeemCode,
            redeem_challenge: redeemChal,
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/assist/console/claim/redeem')) {
        const sig = base64UrlToBytes(String(body?.redeem_sig));
        const msg = buildClaimRedeemSigMessage({
          bindId,
          claimRedeemCode: redeemCode,
          redeemChallenge: base64UrlToBytes(redeemChal),
          consoleKeyFpBytes: kCon.fpBytes,
        });
        expect(await verifyP256IeeeP1363(kCon.publicKey, msg, sig)).toBe(true);
        return new Response(JSON.stringify({ session_id: sessionId, server_time: 1000 }), { status: 200 });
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

    const poll = await client.pollBind(kCon, bindId, pollChal);
    expect(poll.status).toBe('ready');

    const redeemed = await client.redeemClaim(kCon, bindId, redeemCode, redeemChal);
    expect(redeemed.response.session_id).toBe(sessionId);

    const renewed = await client.renewLease(kCon, sessionId, 2, renewChal);
    expect(renewed.seq).toBe(2);

    const ended = await client.endSession(kCon, sessionId, 'rep_end');
    expect(ended.status).toBe('ended');

    const callsBefore = calls.length;
    const prepared = await client.prepareEnd(kCon, sessionId, 'rep_end');
    expect(calls.length).toBe(callsBefore + 1);
    expect(prepared.send()).toBe(true);
    const last = calls[calls.length - 1];
    expect(last.url).toContain(`/assist/sessions/${sessionId}/end/console`);
    expect((last.init as RequestInit).keepalive).toBe(true);

    // Every single call MUST have credentials: 'omit' and cache: 'no-store'.
    for (const call of calls) {
      expect(call.init?.credentials).toBe('omit');
      expect(call.init?.cache).toBe('no-store');
    }
  });

  it('rejects mismatched console_key_fp and mismatched tab_code in registerBind', async () => {
    const kCon = await generateConsoleKey();
    const bindId = 'dGVzdC1iaW5kLWlkLTEyMzQ';
    const bindNonce = bytesToBase64Url(new Uint8Array(32).fill(0x11));
    const pollChal = bytesToBase64Url(new Uint8Array(32).fill(0x22));
    const expectedTabCode = await computeTabCode(bindId, kCon.fpBytes);

    const makeClient = (override: Record<string, unknown>) =>
      createConsoleApiClient({
        baseUrl: 'https://api.hellonexus.com',
        fetchImpl: vi.fn<typeof fetch>().mockImplementation(async (input) => {
          const url = String(input);
          if (url.endsWith('/assist/console/bind/challenge')) {
            return new Response(JSON.stringify({ claim_bind_nonce: bindNonce, expires_at: 9999999999 }), {
              status: 200,
            });
          }
          return new Response(
            JSON.stringify({
              bind_id: bindId,
              console_key_fp: kCon.fpHex,
              tab_code: expectedTabCode,
              poll_challenge: pollChal,
              expires_at: 9999999999,
              ...override,
            }),
            { status: 201 },
          );
        }),
      });

    await expect(makeClient({ console_key_fp: '0'.repeat(64) }).registerBind(kCon)).rejects.toThrow(
      /mismatched console_key_fp/,
    );
    await expect(makeClient({ tab_code: 'FFFF-0000' }).registerBind(kCon)).rejects.toThrow(
      /mismatched tab_code/,
    );
  });

  it('verifies redemption response field-by-field and rejects every spec violation in negative matrix', async () => {
    const dirKey = await generateTestKeyPair();
    const apiKey = await generateTestKeyPair();
    const otherKey = await generateTestKeyPair();
    const kCon = await generateConsoleKey();
    const now = 1_760_000_000;
    const sessionId = '550e8400-e29b-41d4-a716-446655440000';
    const otherSessionId = '550e8400-e29b-41d4-a716-446655440001';
    const deviceKeyFp = '4cc8a582d64b22444fba51f6df20c5717dd7b98750450baeda8f49da3a85ad6d';
    const otherFp = '5cc8a582d64b22444fba51f6df20c5717dd7b98750450baeda8f49da3a85ad6d';
    const webCommit = '0123456789abcdef0123456789abcdef01234567';
    const revokedCommit = '1123456789abcdef0123456789abcdef01234567';
    const lowSecCommit = '2123456789abcdef0123456789abcdef01234567';
    const unlistedCommit = '3123456789abcdef0123456789abcdef01234567';

    const makeDir = async (dirOverrides: Record<string, unknown> = {}) => {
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
          {
            kid: 'api-revoked',
            spki_der: apiKey.spkiB64,
            not_before: now - 3600,
            not_after: now + 86_400,
            purposes: ['rep_cred', 'lease'],
          },
          {
            kid: 'api-expired',
            spki_der: apiKey.spkiB64,
            not_before: now - 7200,
            not_after: now - 10,
            purposes: ['rep_cred', 'lease'],
          },
          {
            kid: 'api-wrong-purpose',
            spki_der: apiKey.spkiB64,
            not_before: now - 3600,
            not_after: now + 86_400,
            purposes: ['revoke'],
          },
        ],
        revoked_api_kids: ['api-revoked'],
        console_bundles: {
          min_security_version: 2,
          allowed_bundles: [
            {
              web_commit: webCommit,
              security_version: 3,
              bundle_integrity_digest: 'sha384-valid',
            },
            {
              web_commit: lowSecCommit,
              security_version: 1,
              bundle_integrity_digest: 'sha384-low',
            },
            {
              web_commit: revokedCommit,
              security_version: 3,
              bundle_integrity_digest: 'sha384-revoked',
            },
          ],
          revoked_web_commits: [revokedCommit],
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
          {
            brand_id: 'suspended-brand',
            brand_name: 'Suspended',
            status: 'suspended',
            entry_point_app_ids: ['com.suspended.app'],
            pc_proof: { min_level: 1, smbios_manufacturers: ['Suspended'], attestation_pubkeys: [] },
            session_policy: { default_duration_min: 60, max_duration_min: 120, allowed_change_groups: [] },
          },
          {
            brand_id: 'strict-brand',
            brand_name: 'StrictBrand',
            status: 'active',
            entry_point_app_ids: ['com.strict.app'],
            pc_proof: { min_level: 3, smbios_manufacturers: ['Strict'], attestation_pubkeys: [] },
            session_policy: { default_duration_min: 60, max_duration_min: 120, allowed_change_groups: [] },
          },
        ],
        ...dirOverrides,
      });
      const { directory } = await verifyBrandDirectoryEnvelope(dirEnv, {
        pinnedDirKeys: { 'dir-1': dirKey.spkiB64 },
        pinnedMinVersion: 1,
        nowSec: now,
        watermarkStore: createMemoryWatermarkStore(),
      });
      return directory;
    };

    const directory = await makeDir();

    const baseRepCred = {
      v: 3,
      session_id: sessionId,
      brand_id: 'ibuypower',
      brand_name: 'iBUYPOWER',
      rep_id: 'rep-123',
      rep_display_name: 'Alex',
      device_key_fp: deviceKeyFp,
      console_key_fp: kCon.fpHex,
      web_commit: webCommit,
      auth_method: 'webauthn_passkey',
      auth_time: now - 5,
      iat: now,
      exp: now + 180,
    };

    const baseLease = {
      v: 3,
      session_id: sessionId,
      brand_id: 'ibuypower',
      rep_id: 'rep-123',
      device_key_fp: deviceKeyFp,
      console_key_fp: kCon.fpHex,
      rid_rest: VALID_RID_REST,
      rid_live: VALID_RID_LIVE,
      max_bytes: 50_000_000,
      seq: 1,
      iat: now,
      exp: now + 180,
      max_session_exp: now + 3600,
    };

    const makeResp = async (opts?: {
      repCred?: Record<string, unknown>;
      lease?: Record<string, unknown>;
      resp?: Partial<ConsoleRedeemResponse>;
      repCredKey?: CryptoKey;
      leaseKey?: CryptoKey;
      repCredKid?: string;
      leaseKid?: string;
      repCredDomain?: AssistEnvelopeDomainSeparator;
      leaseDomain?: AssistEnvelopeDomainSeparator;
    }): Promise<ConsoleRedeemResponse> => {
      const repCredEnv = await signEnvelope(
        opts?.repCredKey ?? apiKey.privateKey,
        opts?.repCredKid ?? 'api-1',
        opts?.repCredDomain ?? ASSIST_DOMAIN_SEPARATORS.repCred,
        { ...baseRepCred, ...(opts?.repCred ?? {}) },
      );
      const leaseEnv = await signEnvelope(
        opts?.leaseKey ?? apiKey.privateKey,
        opts?.leaseKid ?? 'api-1',
        opts?.leaseDomain ?? ASSIST_DOMAIN_SEPARATORS.lease,
        { ...baseLease, ...(opts?.lease ?? {}) },
      );
      return {
        rep_credential: repCredEnv,
        lease: leaseEnv,
        session_id: sessionId,
        brand_id: 'ibuypower',
        locator_4: '4821',
        device_key_fp: deviceKeyFp,
        console_key_fp: kCon.fpHex,
        rid_rest: VALID_RID_REST,
        rid_live: VALID_RID_LIVE,
        relay_url: 'wss://relay.hellonexus.com/ws/support',
        web_commit: webCommit,
        reported_manufacturer: 'iBUYPOWER',
        reported_model: 'Y70 Touch',
        proof_level: 1,
        server_time: now,
        next_renew_challenge: bytesToBase64Url(new Uint8Array(32).fill(0x55)),
        ...(opts?.resp ?? {}),
      };
    };

    const validResp = await makeResp();
    const verified = await verifyRedemptionResponse({
      response: validResp,
      kCon,
      directory,
      monoReqStartSec: 100,
      monoReqEndSec: 101,
      nowMonoSec: 101,
    });
    expect(verified.brandName).toBe('iBUYPOWER');
    expect(verified.reportedManufacturerSanitized).toBe('iBUYPOWER');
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

    const expectReject = async (response: ConsoleRedeemResponse, pattern: RegExp, monoEnd = 101) => {
      await expect(
        verifyRedemptionResponse({
          response,
          kCon,
          directory,
          monoReqStartSec: 100,
          monoReqEndSec: monoEnd,
          nowMonoSec: monoEnd,
        }),
      ).rejects.toThrow(pattern);
    };

    // RTT & relay_url
    await expectReject({ ...validResp, relay_url: 'wss://evil.example/ws/support' }, /relay_allowlist/);
    await expectReject(validResp, /RTT out of bounds/, 120);

    // Signature, domain separator, and K_api key checks
    await expectReject(await makeResp({ repCredKey: otherKey.privateKey }), /signature/i);
    await expectReject(await makeResp({ leaseKey: otherKey.privateKey }), /signature/i);
    await expectReject(
      await makeResp({ repCredDomain: ASSIST_DOMAIN_SEPARATORS.lease }),
      /signature/i,
    );
    await expectReject(await makeResp({ repCredKid: 'api-revoked' }), /key|kid/i);
    await expectReject(await makeResp({ repCredKid: 'api-expired' }), /key|kid/i);
    await expectReject(await makeResp({ leaseKid: 'api-wrong-purpose' }), /key|kid/i);

    // Suspended brand and proof_level < min_level (H2)
    await expectReject(await makeResp({ resp: { brand_id: 'suspended-brand' } }), /not active/);
    await expectReject(
      await makeResp({
        repCred: { brand_id: 'strict-brand' },
        lease: { brand_id: 'strict-brand' },
        resp: { brand_id: 'strict-brand', proof_level: 1 },
      }),
      /min_level/,
    );

    // Field-by-field mismatches
    await expectReject(await makeResp({ resp: { session_id: otherSessionId } }), /session_id mismatch/);
    await expectReject(await makeResp({ repCred: { brand_id: 'strict-brand' } }), /brand_id mismatch/);
    await expectReject(await makeResp({ lease: { rep_id: 'rep-other' } }), /rep_id mismatch/);
    await expectReject(await makeResp({ resp: { device_key_fp: otherFp } }), /device_key_fp mismatch/);
    await expectReject(await makeResp({ resp: { console_key_fp: otherFp } }), /console_key_fp mismatch/);
    await expectReject(await makeResp({ repCred: { web_commit: unlistedCommit } }), /web_commit mismatch/);
    await expectReject(await makeResp({ resp: { rid_rest: VALID_RID_LIVE } }), /rid_rest \/ rid_live/);
    await expectReject(
      await makeResp({
        lease: { rid_rest: VALID_RID_REST, rid_live: VALID_RID_REST },
        resp: { rid_rest: VALID_RID_REST, rid_live: VALID_RID_REST },
      }),
      /rid_rest \/ rid_live/,
    );

    // Bundle allowlist / revocation / security_version
    await expectReject(
      await makeResp({ repCred: { web_commit: revokedCommit }, resp: { web_commit: revokedCommit } }),
      /revoked/,
    );
    await expectReject(
      await makeResp({ repCred: { web_commit: unlistedCommit }, resp: { web_commit: unlistedCommit } }),
      /not in allowed_bundles/,
    );
    await expectReject(
      await makeResp({ repCred: { web_commit: lowSecCommit }, resp: { web_commit: lowSecCommit } }),
      /below min_security_version/,
    );

    // Time bounds
    await expectReject(await makeResp({ repCred: { auth_time: now - 20, iat: now - 10, exp: now } }), /expired/);
    await expectReject(await makeResp({ lease: { iat: now + 60, exp: now + 180 } }), /future/);
    await expectReject(await makeResp({ repCred: { iat: now, exp: now + 181 } }), /1\.\.180s/);
    await expectReject(await makeResp({ lease: { iat: now, exp: now + 181 } }), /1\.\.180s/);
    await expectReject(
      await makeResp({ lease: { iat: now, exp: now + 120, max_session_exp: now + 60 } }),
      /max_session_exp/,
    );
    await expectReject(
      await makeResp({ lease: { iat: now, exp: now + 180, max_session_exp: now + 3601 } }),
      /default_duration_min/,
    );

    // H1 mandatory rep_credential and lease field checks
    await expectReject(
      await makeResp({ repCred: { auth_method: 'password' } }),
      /auth_method/,
    );
    await expectReject(
      await makeResp({ repCred: { auth_time: now + 1 } }),
      /auth_time/,
    );
    await expectReject(
      await makeResp({ repCred: { auth_time: now - 61 } }),
      /auth_time/,
    );
    await expectReject(
      await makeResp({ repCred: { brand_name: 'A'.repeat(65) } }),
      /brand_name/,
    );
    await expectReject(
      await makeResp({ repCred: { rep_display_name: 'B'.repeat(65) } }),
      /rep_display_name/,
    );
    await expectReject(
      await makeResp({ lease: { max_bytes: 0 } }),
      /max_bytes/,
    );
    await expectReject(
      await makeResp({ lease: { max_bytes: undefined } }),
      /max_bytes/,
    );
    await expectReject(
      await makeResp({ lease: { rid_rest: 'short-rid' } }),
      /rid_rest/,
    );
    await expectReject(
      await makeResp({ lease: { rid_live: 'short-rid' } }),
      /rid_live/,
    );
    await expectReject(
      await makeResp({ lease: { seq: 2 } }),
      /lease\.seq must equal 1/,
    );
  });
});
