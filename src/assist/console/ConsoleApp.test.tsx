import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { I18nProvider } from '../../lib/i18n';
import enTranslations from '../../locales/en.json';
import * as cryptoModule from '../crypto';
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
  importCanonicalP256SpkiDer,
  verifyP256IeeeP1363,
  type AssistEnvelopeDomainSeparator,
} from '../shared/envelope';
import { createConsoleDirectoryWatermarkStore } from '../shared/directory';
import {
  buildBindPollSigMessage,
  buildClaimRedeemSigMessage,
  buildConsoleBindSigMessage,
} from './consoleCrypto';
import { ConsoleApp } from './ConsoleApp';
import { SupportSession, type SupportSessionDeps, type SupportSessionSnapshot } from './supportSession';
import type { CobrowseViewerProps } from '../viewer/CobrowseViewer';
import type { AssistConsoleHandoffContext } from './sessionHandoff';

vi.mock('../viewer/CobrowseViewer', () => ({
  CobrowseViewer: ({ transport, onEnd }: CobrowseViewerProps) => (
    <div data-testid="viewer-stub" data-session={transport.sessionId}>
      <button type="button" onClick={onEnd}>
        stub-end
      </button>
    </div>
  ),
}));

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

function createFakeIndexedDb(opts?: { failOpen?: boolean }): IDBFactory {
  const data = new Map<string, unknown>();
  return {
    open(): IDBOpenDBRequest {
      const req = {} as IDBOpenDBRequest;
      queueMicrotask(() => {
        if (opts?.failOpen) {
          Object.defineProperty(req, 'error', { value: new Error('SecurityError: IDB disabled') });
          req.onerror?.(new Event('error'));
          return;
        }
        const db = {
          objectStoreNames: { contains: () => true },
          createObjectStore: () => ({}),
          close: () => {},
          transaction() {
            const tx = {
              error: null as DOMException | null,
              oncomplete: null as ((ev: Event) => void) | null,
              onerror: null as ((ev: Event) => void) | null,
              onabort: null as ((ev: Event) => void) | null,
              aborted: false,
              abort() {
                this.aborted = true;
                queueMicrotask(() => this.onabort?.(new Event('abort')));
              },
              objectStore() {
                return {
                  get(key: string) {
                    const getReq = {} as IDBRequest;
                    queueMicrotask(() => {
                      Object.defineProperty(getReq, 'result', { value: data.get(key) });
                      getReq.onsuccess?.(new Event('success'));
                    });
                    return getReq;
                  },
                  put(val: unknown, key: string) {
                    const putReq = {} as IDBRequest;
                    queueMicrotask(() => {
                      if (!tx.aborted) {
                        data.set(key, val);
                        tx.oncomplete?.(new Event('complete'));
                      }
                    });
                    return putReq;
                  },
                };
              },
            };
            return tx;
          },
        } as unknown as IDBDatabase;
        Object.defineProperty(req, 'result', { value: db });
        req.onsuccess?.(new Event('success'));
      });
      return req;
    },
  } as unknown as IDBFactory;
}

const VALID_RID_REST = bytesToBase64Url(new Uint8Array(16).fill(0xaa));
const VALID_RID_LIVE = bytesToBase64Url(new Uint8Array(16).fill(0xbb));
const STATIC_DIR_URL = 'https://static.hellonexus.com/assist/directory.bin';

async function buildSignedConsoleFixture(opts?: {
  proofLevel?: number;
  transientPollFailures?: number;
  terminalPollStatus?: number;
}) {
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
  const freshPollChal = bytesToBase64Url(new Uint8Array(32).fill(0x29));
  const redeemChal = bytesToBase64Url(new Uint8Array(32).fill(0x33));
  const renewChal = bytesToBase64Url(new Uint8Array(32).fill(0x44));
  const endChal = bytesToBase64Url(new Uint8Array(32).fill(0x55));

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
  let registeredFpBytes = new Uint8Array(32);
  let registeredPubKey: CryptoKey | null = null;
  let activePollChallenge = pollChal;
  let pollAttempts = 0;
  let pollChallengeRefreshes = 0;
  let verifiedBindSig = false;
  let verifiedPollSig = false;
  let verifiedRedeemSig = false;

  const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
    const url = String(input);
    expect(init?.credentials).toBe('omit');

    if (url === STATIC_DIR_URL) {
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
      const body = JSON.parse(String(init?.body)) as {
        console_key_spki_der: string;
        claim_bind_nonce: string;
        bind_sig: string;
      };
      const spki = base64UrlToBytes(body.console_key_spki_der);
      const parsed = await importCanonicalP256SpkiDer(spki);
      registeredPubKey = parsed.publicKey;
      const fpBuf = new Uint8Array(await crypto.subtle.digest('SHA-256', spki));
      registeredFpBytes = fpBuf;
      registeredConsoleKeyFp = Array.from(fpBuf, (b) => b.toString(16).padStart(2, '0')).join('');
      const bindMsg = buildConsoleBindSigMessage({
        claimBindNonce: base64UrlToBytes(body.claim_bind_nonce),
        consoleKeyFpBytes: fpBuf,
      });
      const ok = await verifyP256IeeeP1363(parsed.publicKey, bindMsg, base64UrlToBytes(body.bind_sig));
      expect(ok).toBe(true);
      verifiedBindSig = true;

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
    if (url.endsWith(`/assist/console/bind/${bindId}/poll/challenge`)) {
      pollChallengeRefreshes += 1;
      activePollChallenge = freshPollChal;
      return new Response(JSON.stringify({ poll_challenge: freshPollChal, expires_at: now + 30 }), {
        status: 200,
      });
    }
    if (url.endsWith(`/assist/console/bind/${bindId}/poll`)) {
      const body = JSON.parse(String(init?.body)) as { poll_challenge: string; poll_sig: string };
      expect(registeredPubKey).not.toBeNull();
      expect(body.poll_challenge).toBe(activePollChallenge);
      const pollMsg = buildBindPollSigMessage({
        bindId,
        pollChallenge: base64UrlToBytes(body.poll_challenge),
        consoleKeyFpBytes: registeredFpBytes,
      });
      const ok = await verifyP256IeeeP1363(
        registeredPubKey!,
        pollMsg,
        base64UrlToBytes(body.poll_sig),
      );
      expect(ok).toBe(true);
      verifiedPollSig = true;

      pollAttempts += 1;
      if (opts?.terminalPollStatus) {
        return new Response(JSON.stringify({ message: 'bind expired' }), {
          status: opts.terminalPollStatus,
        });
      }
      if (opts?.transientPollFailures && pollAttempts <= opts.transientPollFailures) {
        return new Response(JSON.stringify({ message: 'temporary outage' }), { status: 503 });
      }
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
      const body = JSON.parse(String(init?.body)) as {
        bind_id: string;
        claim_redeem_code: string;
        redeem_challenge: string;
        redeem_sig: string;
      };
      const redeemMsg = buildClaimRedeemSigMessage({
        bindId: body.bind_id,
        claimRedeemCode: body.claim_redeem_code,
        redeemChallenge: base64UrlToBytes(body.redeem_challenge),
        consoleKeyFpBytes: registeredFpBytes,
      });
      const ok = await verifyP256IeeeP1363(
        registeredPubKey!,
        redeemMsg,
        base64UrlToBytes(body.redeem_sig),
      );
      expect(ok).toBe(true);
      verifiedRedeemSig = true;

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
        auth_method: 'webauthn_passkey',
        auth_time: now - 5,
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
        rid_rest: VALID_RID_REST,
        rid_live: VALID_RID_LIVE,
        max_bytes: 50_000_000,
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
          rid_rest: VALID_RID_REST,
          rid_live: VALID_RID_LIVE,
          relay_url: 'wss://relay.hellonexus.com/ws/support',
          web_commit: webCommit,
          reported_manufacturer: 'iBUYPOWER',
          reported_model: 'Y70 Touch',
          proof_level: opts?.proofLevel ?? 1,
          server_time: now,
          next_renew_challenge: renewChal,
        }),
        { status: 200 },
      );
    }
    if (url.endsWith(`/assist/sessions/${sessionId}/end/console/challenge`)) {
      return new Response(JSON.stringify({ end_challenge: endChal, expires_at: now + 30 }), {
        status: 200,
      });
    }
    if (url.endsWith(`/assist/sessions/${sessionId}/end/console`)) {
      return new Response(JSON.stringify({ status: 'ended' }), { status: 200 });
    }
    return new Response('not found', { status: 404 });
  });

  return {
    dirKey,
    bindId,
    redeemCode,
    fetchMock,
    getStats: () => ({
      verifiedBindSig,
      verifiedPollSig,
      verifiedRedeemSig,
      pollChallengeRefreshes,
    }),
  };
}

const REP_ORIGIN = 'https://assist.test:18445';

function makeParent() {
  return { postMessage: vi.fn() };
}

function claimMessages(parent: ReturnType<typeof makeParent>) {
  return parent.postMessage.mock.calls.filter(
    (c) => (c[0] as { type?: string }).type === 'nexus-assist/claim-request',
  );
}

async function enterCode(code: string) {
  await waitFor(() => {
    expect(screen.getByTestId('console-code-field')).toBeInTheDocument();
  });
  fireEvent.input(screen.getByLabelText(/customer code/i), { target: { value: code } });
  fireEvent.click(screen.getByRole('button', { name: /^Connect$/i }));
}

describe('ConsoleApp one-code bootstrap, redemption, and failure paths', () => {
  let parentWin = makeParent();
  beforeEach(() => {
    parentWin = makeParent();
  });

  it('verifies bind_sig, poll_sig, redeem_sig, uses IndexedDB store, displays self-reported PC proof (even if proof_level=3), hands off 6 secret digits, and supports endSession', async () => {
    const fixture = await buildSignedConsoleFixture({ proofLevel: 3 });
    let capturedHandoff: AssistConsoleHandoffContext | null = null;
    let capturedDigits = '';

    window.localStorage.clear();
    window.sessionStorage.clear();

    render(
      <I18nProvider initialLanguage="en" initialTranslations={enTranslations}>
        <ConsoleApp
          parentWindow={parentWin}
          config={{
            directoryUrl: STATIC_DIR_URL,
            pinnedDirKeys: { 'dir-1': fixture.dirKey.spkiB64 },
            pinnedMinVersion: 1,
            repOrigin: REP_ORIGIN,
            pollIntervalMs: 1000,
          }}
          watermarkStore={createConsoleDirectoryWatermarkStore(createFakeIndexedDb())}
          fetchImpl={fixture.fetchMock}
          onReadyForTunnel={(ctx, digits) => {
            capturedHandoff = ctx;
            capturedDigits = digits;
          }}
        />
      </I18nProvider>,
    );

    await enterCode('4821 907 315');

    // Only the public bind id, the 4 locator digits and the tab code go to the rep page,
    // addressed to the exact rep origin; the 6 secret digits never do.
    expect(claimMessages(parentWin)).toHaveLength(1);
    const [claim, targetOrigin] = claimMessages(parentWin)[0];
    expect(targetOrigin).toBe(REP_ORIGIN);
    expect(claim).toEqual({
      type: 'nexus-assist/claim-request',
      bindId: fixture.bindId,
      locator4: '4821',
      tabCode: expect.stringMatching(/^[0-9A-F]{4}-[0-9A-F]{4}$/),
    });
    expect(JSON.stringify(parentWin.postMessage.mock.calls)).not.toContain('907315');
    expect(parentWin.postMessage).toHaveBeenCalledWith(
      { type: 'nexus-assist/frame-state', state: 'busy' },
      REP_ORIGIN,
    );
    expect((screen.queryByLabelText(/customer code/i) as HTMLInputElement | null)?.value ?? '').toBe('');

    await waitFor(
      () => {
        expect(screen.getByTestId('console-code-entry')).toBeInTheDocument();
      },
      { timeout: 3000 },
    );

    // H2: even when API returns proof_level: 3, console NEVER shows "attested" without verifying attestation.
    const proofEl = screen.getByTestId('console-pc-proof');
    expect(proofEl).toHaveTextContent(
      'PC proof: manufacturer string (self-reported) (iBUYPOWER Y70 Touch)',
    );
    expect(proofEl.textContent?.toLowerCase()).not.toContain('attested');

    expect(fixture.getStats()).toMatchObject({
      verifiedBindSig: true,
      verifiedPollSig: true,
      verifiedRedeemSig: true,
    });

    await waitFor(() => {
      expect(capturedHandoff).not.toBeNull();
      expect(capturedDigits).toBe('907315');
    });

    // The secret digits reach no network request from the console either.
    expect(JSON.stringify(fixture.fetchMock.mock.calls)).not.toContain('907315');

    // End session button works cleanly
    fireEvent.click(screen.getByRole('button', { name: /End session/i }));
    await waitFor(() => {
      expect(screen.getByText(/The support session has been ended/i)).toBeInTheDocument();
    });

    // Assert NO secret ever appeared in URL, localStorage, or sessionStorage.
    expect(window.location.href).not.toContain('907315');
    expect(window.location.href).not.toContain(fixture.redeemCode);
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });

  it('retries polling via /poll/challenge on transient 503 error and succeeds (M3)', async () => {
    const fixture = await buildSignedConsoleFixture({ transientPollFailures: 1 });
    render(
      <I18nProvider initialLanguage="en" initialTranslations={enTranslations}>
        <ConsoleApp
          parentWindow={parentWin}
          config={{
            directoryUrl: STATIC_DIR_URL,
            pinnedDirKeys: { 'dir-1': fixture.dirKey.spkiB64 },
            pinnedMinVersion: 1,
            repOrigin: REP_ORIGIN,
            pollIntervalMs: 1000,
          }}
          watermarkStore={createConsoleDirectoryWatermarkStore(createFakeIndexedDb())}
          fetchImpl={fixture.fetchMock}
        />
      </I18nProvider>,
    );

    await enterCode('4821907315');
    await waitFor(
      () => {
        expect(screen.getByTestId('console-code-entry')).toBeInTheDocument();
      },
      { timeout: 5000 },
    );
    expect(fixture.getStats().pollChallengeRefreshes).toBe(1);
  });

  it('fails closed on terminal 410 poll error (M3)', async () => {
    const fixture = await buildSignedConsoleFixture({ terminalPollStatus: 410 });
    render(
      <I18nProvider initialLanguage="en" initialTranslations={enTranslations}>
        <ConsoleApp
          parentWindow={parentWin}
          config={{
            directoryUrl: STATIC_DIR_URL,
            pinnedDirKeys: { 'dir-1': fixture.dirKey.spkiB64 },
            pinnedMinVersion: 1,
            repOrigin: REP_ORIGIN,
            pollIntervalMs: 1000,
          }}
          watermarkStore={createConsoleDirectoryWatermarkStore(createFakeIndexedDb())}
          fetchImpl={fixture.fetchMock}
        />
      </I18nProvider>,
    );

    await enterCode('4821907315');
    await waitFor(
      () => {
        expect(screen.getByRole('alert')).toHaveTextContent(/expired/i);
      },
      { timeout: 4000 },
    );
  });

  it('shows dir-memory-fallback badge when IndexedDB is unavailable', async () => {
    const fixture = await buildSignedConsoleFixture();
    render(
      <I18nProvider initialLanguage="en" initialTranslations={enTranslations}>
        <ConsoleApp
          parentWindow={parentWin}
          config={{
            directoryUrl: STATIC_DIR_URL,
            pinnedDirKeys: { 'dir-1': fixture.dirKey.spkiB64 },
            pinnedMinVersion: 1,
            repOrigin: REP_ORIGIN,
            pollIntervalMs: 1000,
          }}
          watermarkStore={createConsoleDirectoryWatermarkStore(createFakeIndexedDb({ failOpen: true }))}
          fetchImpl={fixture.fetchMock}
        />
      </I18nProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('dir-memory-fallback')).toBeInTheDocument();
    });
  });

  it('fails closed when X25519 is unsupported, when directoryUrl is missing, or when directory fetch fails', async () => {
    // 1. X25519 unsupported
    const probeSpy = vi.spyOn(cryptoModule, 'probeX25519Support').mockResolvedValueOnce(false);
    const { unmount } = render(
      <I18nProvider initialLanguage="en" initialTranslations={enTranslations}>
        <ConsoleApp
          parentWindow={parentWin}
          config={{
            directoryUrl: STATIC_DIR_URL,
            pinnedDirKeys: {},
            pinnedMinVersion: 1,
            repOrigin: REP_ORIGIN,
          }}
          fetchImpl={vi.fn<typeof fetch>()}
        />
      </I18nProvider>,
    );
    await waitFor(() => {
      expect(screen.getByText(/Unsupported browser/i)).toBeInTheDocument();
    });
    probeSpy.mockRestore();
    unmount();

    // 2. Missing directoryUrl (M2: required build-time setting with no default)
    const noFetch = vi.fn<typeof fetch>();
    const missingRender = render(
      <I18nProvider initialLanguage="en" initialTranslations={enTranslations}>
        <ConsoleApp
          parentWindow={parentWin}
          config={{
            directoryUrl: '',
            pinnedDirKeys: {},
            pinnedMinVersion: 1,
            repOrigin: REP_ORIGIN,
          }}
          fetchImpl={noFetch}
        />
      </I18nProvider>,
    );
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Brand directory URL is not configured/i);
    });
    expect(noFetch).not.toHaveBeenCalled();
    missingRender.unmount();

    // 3. Directory fetch failure
    const failingFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response('service unavailable', { status: 503 }),
    );
    render(
      <I18nProvider initialLanguage="en" initialTranslations={enTranslations}>
        <ConsoleApp
          parentWindow={parentWin}
          config={{
            directoryUrl: STATIC_DIR_URL,
            pinnedDirKeys: {},
            pinnedMinVersion: 1,
            repOrigin: REP_ORIGIN,
          }}
          fetchImpl={failingFetch}
        />
      </I18nProvider>,
    );
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Console bootstrap failed/i);
    });
  });

  it('shows the live view on ACTIVE_CONNECTED and removes it on the end button, ENDED, and pagehide', async () => {
    const scenarios: Array<'endButton' | 'sessionEnded' | 'pagehide'> = ['endButton', 'sessionEnded', 'pagehide'];

    for (const scenario of scenarios) {
      const fixture = await buildSignedConsoleFixture();
      let capturedDeps: SupportSessionDeps | null = null;

      const startSpy = vi
        .spyOn(SupportSession.prototype, 'startHandshake')
        .mockImplementation(function (this: SupportSession) {
          const self = this as unknown as { deps: SupportSessionDeps; serviceVersion: string };
          self.serviceVersion = '2.9.1';
          capturedDeps = self.deps;
          const activeSnap: SupportSessionSnapshot = {
            ...this.getSnapshot(),
            state: 'ACTIVE_CONNECTED',
            serviceVersion: '2.9.1',
          };
          capturedDeps.onStateChange?.(activeSnap);
          capturedDeps.onActive?.(this.getTransport());
        });
      const endSpy = vi
        .spyOn(SupportSession.prototype, 'endSession')
        .mockResolvedValue(undefined);

      const view = render(
        <I18nProvider initialLanguage="en" initialTranslations={enTranslations}>
          <ConsoleApp
            parentWindow={parentWin}
            config={{
              directoryUrl: STATIC_DIR_URL,
              pinnedDirKeys: { 'dir-1': fixture.dirKey.spkiB64 },
              pinnedMinVersion: 1,
              repOrigin: REP_ORIGIN,
              pollIntervalMs: 1000,
            }}
            watermarkStore={createConsoleDirectoryWatermarkStore(createFakeIndexedDb())}
            fetchImpl={fixture.fetchMock}
          />
        </I18nProvider>,
      );

      await enterCode('4821 907 315');

      await waitFor(() => expect(screen.getByTestId('viewer-stub')).toBeInTheDocument(), { timeout: 4000 });
      // The rep page is told to give the frame the whole window, addressed to the rep origin only.
      await waitFor(() => {
        expect(parentWin.postMessage).toHaveBeenCalledWith(
          { type: 'nexus-assist/frame-state', state: 'active' },
          REP_ORIGIN,
        );
      });

      if (scenario === 'endButton') {
        await act(async () => {
          fireEvent.click(screen.getByRole('button', { name: 'stub-end' }));
        });
        expect(endSpy).toHaveBeenCalled();
      } else if (scenario === 'sessionEnded') {
        await act(async () => {
          capturedDeps!.onStateChange?.({
            state: 'ENDED',
            epoch: 1,
            consoleAttempts: 1,
            leaseSeq: 1,
            maxSessionExp: 0,
            serviceVersion: '2.9.1',
            endReason: 'host_end',
            lastError: null,
          });
        });
      } else {
        await act(async () => {
          window.dispatchEvent(new Event('pagehide'));
        });
        // Closing the rep tab asks the session to end, so the customer sees the rep leave.
        expect(endSpy).toHaveBeenCalledWith('rep_end');
      }

      if (scenario !== 'pagehide') {
        await waitFor(() => expect(screen.queryByTestId('viewer-stub')).not.toBeInTheDocument());
      }

      view.unmount();
      startSpy.mockRestore();
      endSpy.mockRestore();
    }
  });

  it('rejects a malformed customer code without posting anything to the rep page', async () => {
    const fixture = await buildSignedConsoleFixture();
    render(
      <I18nProvider initialLanguage="en" initialTranslations={enTranslations}>
        <ConsoleApp
          parentWindow={parentWin}
          config={{
            directoryUrl: STATIC_DIR_URL,
            pinnedDirKeys: { 'dir-1': fixture.dirKey.spkiB64 },
            pinnedMinVersion: 1,
            repOrigin: REP_ORIGIN,
          }}
          watermarkStore={createConsoleDirectoryWatermarkStore(createFakeIndexedDb())}
          fetchImpl={fixture.fetchMock}
        />
      </I18nProvider>,
    );
    await enterCode('4821 907');
    expect(screen.getByRole('alert')).toHaveTextContent(/10-digit code/i);
    expect(claimMessages(parentWin)).toHaveLength(0);
  });

  it('keeps a half-typed code when the unused bind restarts underneath it', async () => {
    const fixture = await buildSignedConsoleFixture();
    render(
      <I18nProvider initialLanguage="en" initialTranslations={enTranslations}>
        <ConsoleApp
          parentWindow={parentWin}
          config={{
            directoryUrl: STATIC_DIR_URL,
            pinnedDirKeys: { 'dir-1': fixture.dirKey.spkiB64 },
            pinnedMinVersion: 1,
            repOrigin: REP_ORIGIN,
            bindRestartDelayMs: 1500,
          }}
          watermarkStore={createConsoleDirectoryWatermarkStore(createFakeIndexedDb())}
          fetchImpl={fixture.fetchMock}
        />
      </I18nProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('console-code-field')).toBeInTheDocument());
    fireEvent.input(screen.getByLabelText(/customer code/i), { target: { value: '4821 90' } });
    const binds = () => fixture.fetchMock.mock.calls.filter(([url]) => String(url).includes('/console/bind') && !String(url).includes('/poll')).length;
    const before = binds();
    await waitFor(() => expect(binds()).toBeGreaterThan(before), { timeout: 4000 });
    await waitFor(() => expect(screen.getByTestId('console-code-field')).toBeInTheDocument());
    expect(screen.getByLabelText(/customer code/i)).toHaveValue('4821 90');
  }, 15000);

  it('does nothing when it is not framed, or when no rep origin can be determined', async () => {
    const noFetch = vi.fn<typeof fetch>();
    const config = { directoryUrl: STATIC_DIR_URL, pinnedDirKeys: {}, pinnedMinVersion: 1 };
    const unframed = render(
      <I18nProvider initialLanguage="en" initialTranslations={enTranslations}>
        <ConsoleApp parentWindow={null} config={{ ...config, repOrigin: REP_ORIGIN }} fetchImpl={noFetch} />
      </I18nProvider>,
    );
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/Open Remote Assist/i);
    });
    unframed.unmount();

    // jsdom's own origin is plain http on localhost: nothing can be derived, so fail closed.
    render(
      <I18nProvider initialLanguage="en" initialTranslations={enTranslations}>
        <ConsoleApp parentWindow={parentWin} config={config} fetchImpl={noFetch} />
      </I18nProvider>,
    );
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/Open Remote Assist/i);
    });
    expect(noFetch).not.toHaveBeenCalled();
    expect(parentWin.postMessage).not.toHaveBeenCalled();
  });
});
