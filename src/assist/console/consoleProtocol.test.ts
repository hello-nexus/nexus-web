// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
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
import { verifyP256IeeeP1363 } from '../shared/envelope';
import {
  buildConsoleEndSigMessage,
  buildLeaseRenewSigMessage,
  generateConsoleKey,
} from './consoleCrypto';
import {
  createConsoleApiClient,
  verifyClaimGrant,
  type ClaimGrant,
} from './consoleApi';
import { buildConsoleHandoffContext } from './sessionHandoff';

function envelope(payload: Record<string, unknown>): string {
  return bytesToBase64Url(
    concatBytes(lv8(ascii('api-1')), lv16(utf8(JSON.stringify(payload))), new Uint8Array(64).fill(7)),
  );
}

const VALID_RID_REST = bytesToBase64Url(new Uint8Array(16).fill(0xa1));
const VALID_RID_LIVE = bytesToBase64Url(new Uint8Array(16).fill(0xb2));

describe('Console K_con, PoP signatures, cookieless API, and claim grant checks', () => {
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

  it('builds and verifies both PoP preimages (lease renew, console end)', async () => {
    const kCon = await generateConsoleKey();
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const sessionId = '550e8400-e29b-41d4-a716-446655440000';

    const cases: Array<{ name: string; msg: Uint8Array<ArrayBuffer>; expected: Uint8Array<ArrayBuffer> }> = [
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
    const renewChal = bytesToBase64Url(new Uint8Array(32).fill(0x33));
    const endChal = bytesToBase64Url(new Uint8Array(32).fill(0x44));

    const calls: Array<{ url: string; init?: RequestInit; body?: Record<string, unknown> }> = [];
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const url = String(input);
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
      calls.push({ url, init, body });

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

    const renewed = await client.renewLease(kCon, sessionId, 2, renewChal);
    expect(renewed.seq).toBe(2);

    const ended = await client.endSession(kCon, sessionId, 'rep_end');
    expect(ended.status).toBe('ended');

    expect(calls).toHaveLength(3);
    for (const call of calls) {
      expect(new Headers(call.init?.headers).has('authorization')).toBe(false);
      expect(call.init?.credentials).toBe('omit');
      expect(call.init?.cache).toBe('no-store');
    }
  });

  it('accepts a consistent claim grant and rejects every mismatch', async () => {
    const kCon = await generateConsoleKey();
    const now = 1_760_000_000;
    const sessionId = '550e8400-e29b-41d4-a716-446655440000';
    const otherSessionId = '550e8400-e29b-41d4-a716-446655440001';
    const deviceKeyFp = '4cc8a582d64b22444fba51f6df20c5717dd7b98750450baeda8f49da3a85ad6d';
    const otherFp = '5cc8a582d64b22444fba51f6df20c5717dd7b98750450baeda8f49da3a85ad6d';
    const webCommit = '0123456789abcdef0123456789abcdef01234567';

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
    const makeGrant = (o: {
      repCred?: Record<string, unknown>;
      lease?: Record<string, unknown>;
      grant?: Partial<ClaimGrant>;
    } = {}): ClaimGrant => ({
      rep_credential: envelope({ ...baseRepCred, ...o.repCred }),
      lease: envelope({ ...baseLease, ...o.lease }),
      session_id: sessionId,
      brand_id: 'ibuypower',
      locator_4: '4821',
      device_key_fp: deviceKeyFp,
      console_key_fp: kCon.fpHex,
      rid_rest: VALID_RID_REST,
      rid_live: VALID_RID_LIVE,
      relay_url: 'wss://relay-assist.hellonexus.com/ws/support',
      web_commit: webCommit,
      reported_model: 'Y70 Touch',
      server_time: now,
      next_renew_challenge: bytesToBase64Url(new Uint8Array(32).fill(0x55)),
      ...o.grant,
    });
    const check = (grant: ClaimGrant, monoReqEndSec = 101) =>
      verifyClaimGrant({ grant, kCon, monoReqStartSec: 100, monoReqEndSec });

    const verified = check(makeGrant());
    expect(verified.brandName).toBe('iBUYPOWER');
    expect(verified.reportedModelSanitized).toBe('Y70 Touch');

    const handoff = buildConsoleHandoffContext({ verified, kCon, api: createConsoleApiClient() });
    const cpaceSession = await handoff.startCPaceHandshake('907315', crypto.getRandomValues(new Uint8Array(32)));
    expect(cpaceSession.publicShare.length).toBe(32);

    expect(() => check(makeGrant(), 120)).toThrow(/RTT out of bounds/);
    expect(() => check(makeGrant(), 99)).toThrow(/RTT out of bounds/);
    const cases: Array<[Parameters<typeof makeGrant>[0], RegExp]> = [
      [{ grant: { relay_url: 'https://relay-assist.hellonexus.com/ws/support' } }, /relay_url/],
      [{ grant: { relay_url: 'wss://relay-assist.hellonexus.com/other' } }, /relay_url/],
      [{ grant: { server_time: 0 } }, /server_time/],
      [{ grant: { next_renew_challenge: 'short' } }, /next_renew_challenge/],
      [{ grant: { rep_credential: 'AAAA' } }, /truncated/],
      [{ grant: { session_id: otherSessionId } }, /session_id mismatch/],
      [{ repCred: { brand_id: 'other-brand' } }, /brand_id mismatch/],
      [{ lease: { rep_id: 'rep-other' } }, /rep_id mismatch/],
      [{ grant: { device_key_fp: otherFp } }, /device_key_fp mismatch/],
      [{ grant: { console_key_fp: otherFp } }, /console_key_fp mismatch/],
      // Consistent everywhere, but for another console's key.
      [
        { repCred: { console_key_fp: otherFp }, lease: { console_key_fp: otherFp }, grant: { console_key_fp: otherFp } },
        /console_key_fp mismatch/,
      ],
      [{ repCred: { web_commit: 'f'.repeat(40) } }, /web_commit mismatch/],
      [{ grant: { rid_rest: VALID_RID_LIVE } }, /rid_rest \/ rid_live/],
      [{ lease: { rid_live: VALID_RID_REST }, grant: { rid_live: VALID_RID_REST } }, /rid_rest \/ rid_live/],
      [{ grant: { locator_4: '48210' } }, /locator_4/],
      [{ repCred: { auth_time: now - 20, iat: now - 10, exp: now } }, /expired/],
      [{ lease: { iat: now + 60, exp: now + 180 } }, /future/],
      [{ repCred: { exp: now + 181 } }, /1\.\.180s/],
      [{ lease: { exp: now + 181 } }, /1\.\.180s/],
      [{ lease: { exp: now + 120, max_session_exp: now + 60 } }, /max_session_exp/],
      [{ lease: { max_session_exp: now + 7201 } }, /session cap/],
      [{ repCred: { auth_method: 'password' } }, /auth_method/],
      [{ repCred: { auth_time: now + 1 } }, /auth_time/],
      [{ repCred: { auth_time: now - 61 } }, /auth_time/],
      [{ repCred: { brand_name: 'A'.repeat(65) } }, /brand_name/],
      [{ repCred: { rep_display_name: 'B'.repeat(65) } }, /rep_display_name/],
      [{ lease: { max_bytes: 0 } }, /max_bytes/],
      [{ lease: { max_bytes: undefined } }, /max_bytes/],
      [{ lease: { rid_rest: 'short-rid' } }, /rid_rest/],
      [{ lease: { rid_live: 'short-rid' } }, /rid_live/],
      [{ lease: { seq: 2 } }, /lease\.seq must equal 1/],
    ];
    for (const [overrides, pattern] of cases) {
      expect(() => check(makeGrant(overrides)), JSON.stringify(overrides)).toThrow(pattern);
    }
  });
});
