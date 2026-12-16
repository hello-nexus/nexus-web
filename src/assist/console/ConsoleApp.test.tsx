import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { I18nProvider } from '../../lib/i18n';
import enTranslations from '../../locales/en.json';
import { computeTabCode } from '../crypto/transcript';
import {
  ascii,
  base64UrlToBytes,
  bytesToBase64Url,
  concatBytes,
  lv16,
  lv8,
  utf8,
} from '../shared/encoding';
import {
  ASSIST_DOMAIN_SEPARATORS,
  type AssistEnvelopeDomainSeparator,
} from '../shared/envelope';
import { createMemoryWatermarkStore } from '../shared/directory';
import { ConsoleApp } from './ConsoleApp';
import type { AssistConsoleHandoffContext } from './sessionHandoff';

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

describe('ConsoleApp end-to-end bootstrap, redemption, and secret code entry', () => {
  it('bootstraps, polls, redeems, displays self-reported PC proof, hands off 6 secret digits, and never puts secrets in URL or storage', async () => {
    const dirKey = await generateTestKeyPair();
    const apiKey = await generateTestKeyPair();
    const now = Math.floor(Date.now() / 1000);
    const sessionId = '550e8400-e29b-41d4-a716-446655440000';
    const deviceKeyFp = '4cc8a582d64b22444fba51f6df20c5717dd7b98750450baeda8f49da3a85ad6d';
    const webCommit = '0123456789abcdef0123456789abcdef01234567';
    const bindId = 'dGVzdC1iaW5kLWlkLTEyMzQ';
    const redeemCode = 'redeem-secret-123';
    const bindNonce = bytesToBase64Url(new Uint8Array(32).fill(0x11));
    const pollChal = bytesToBase64Url(new Uint8Array(32).fill(0x22));
    const redeemChal = bytesToBase64Url(new Uint8Array(32).fill(0x33));
    const renewChal = bytesToBase64Url(new Uint8Array(32).fill(0x44));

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

    let registeredConsoleKeyFp = '';
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const url = String(input);
      expect(init?.credentials).toBe('omit');

      if (url.endsWith('/assist/directory')) {
        return new Response(JSON.stringify({ envelope: dirEnv }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.endsWith('/assist/console/bind/challenge')) {
        return new Response(JSON.stringify({ claim_bind_nonce: bindNonce, expires_at: now + 60 }), {
          status: 200,
        });
      }
      if (url.endsWith('/assist/console/bind')) {
        const body = JSON.parse(String(init?.body)) as { console_key_spki_der: string };
        const spki = base64UrlToBytes(body.console_key_spki_der);
        const fpBuf = new Uint8Array(await crypto.subtle.digest('SHA-256', spki));
        registeredConsoleKeyFp = Array.from(fpBuf, (b) => b.toString(16).padStart(2, '0')).join('');
        const tabCode = await computeTabCode(bindId, fpBuf);
        return new Response(
          JSON.stringify({
            bind_id: bindId,
            console_key_fp: registeredConsoleKeyFp,
            tab_code: tabCode,
            poll_challenge: pollChal,
            expires_at: now + 120,
          }),
          { status: 201 },
        );
      }
      if (url.includes(`/assist/console/bind/${bindId}/poll`)) {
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
        const repCred = await signEnvelope(apiKey.privateKey, 'api-1', ASSIST_DOMAIN_SEPARATORS.repCred, {
          v: 3,
          session_id: sessionId,
          brand_id: 'ibuypower',
          brand_name: 'iBUYPOWER',
          rep_id: 'rep-1',
          rep_display_name: 'Alex',
          device_key_fp: deviceKeyFp,
          console_key_fp: registeredConsoleKeyFp,
          web_commit: webCommit,
          iat: now,
          exp: now + 180,
        });
        const lease = await signEnvelope(apiKey.privateKey, 'api-1', ASSIST_DOMAIN_SEPARATORS.lease, {
          v: 3,
          session_id: sessionId,
          brand_id: 'ibuypower',
          rep_id: 'rep-1',
          device_key_fp: deviceKeyFp,
          console_key_fp: registeredConsoleKeyFp,
          rid_rest: 'rid-rest-1',
          rid_live: 'rid-live-1',
          seq: 1,
          iat: now,
          exp: now + 180,
          max_session_exp: now + 3600,
        });
        return new Response(
          JSON.stringify({
            rep_credential: repCred,
            lease,
            session_id: sessionId,
            brand_id: 'ibuypower',
            locator_4: '4821',
            device_key_fp: deviceKeyFp,
            console_key_fp: registeredConsoleKeyFp,
            rid_rest: 'rid-rest-1',
            rid_live: 'rid-live-1',
            relay_url: 'wss://relay.hellonexus.com/ws/support',
            web_commit: webCommit,
            reported_model: 'Y70 Touch',
            proof_level: 1,
            server_time: now,
            next_renew_challenge: renewChal,
          }),
          { status: 200 },
        );
      }
      return new Response('not found', { status: 404 });
    });

    let capturedHandoff: AssistConsoleHandoffContext | null = null;
    let capturedDigits = '';

    window.localStorage.clear();
    window.sessionStorage.clear();

    render(
      <I18nProvider initialLanguage="en" initialTranslations={enTranslations}>
        <ConsoleApp
          config={{
            directoryUrl: 'https://api.hellonexus.com/assist/directory',
            pinnedDirKeys: { 'dir-1': dirKey.spkiB64 },
            pinnedMinVersion: 1,
            pollIntervalMs: 1000,
          }}
          watermarkStore={createMemoryWatermarkStore()}
          fetchImpl={fetchMock}
          onReadyForTunnel={(ctx, digits) => {
            capturedHandoff = ctx;
            capturedDigits = digits;
          }}
        />
      </I18nProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('console-bind-id')).toHaveTextContent(bindId);
    });

    await waitFor(
      () => {
        expect(screen.getByTestId('console-code-entry')).toBeInTheDocument();
      },
      { timeout: 3000 },
    );

    expect(screen.getByTestId('console-pc-proof')).toHaveTextContent(
      'PC proof: manufacturer string (self-reported) (Y70 Touch)',
    );

    fireEvent.input(screen.getByLabelText(/6-digit secret code/i), {
      target: { value: '907315' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Continue to secure session/i }));

    await waitFor(() => {
      expect(capturedHandoff).not.toBeNull();
      expect(capturedDigits).toBe('907315');
    });

    // Assert NO secret ever appeared in URL, localStorage, or sessionStorage.
    expect(window.location.href).not.toContain('907315');
    expect(window.location.href).not.toContain(redeemCode);
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });
});
