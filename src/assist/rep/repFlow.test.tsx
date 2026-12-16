import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { AuthBackend } from '../../api/authBackend';
import { I18nProvider } from '../../lib/i18n';
import enTranslations from '../../locales/en.json';
import { computeTabCode } from '../crypto/transcript';
import { bytesToBase64Url, hexToBytes } from '../shared/encoding';
import * as webauthn from '../shared/webauthn';
import {
  inspectLocationForPrefill,
  installPrefillGuard,
  isSuspiciousPostMessage,
} from './prefillGuard';
import {
  createRepApiClient,
  type AssistAuditEvent,
  type AssistDevice,
  type AssistRepMembership,
  type PublicPasskeySummary,
  type RepApiClient,
} from './repApi';
import { ClaimTab } from './ClaimTab';
import { AuditTab, DevicesAdminTab, PasskeysTab, RepsAdminTab } from './AdminTabs';
import { RepApp } from './RepApp';

describe('Rep pages prefill rejection, tab_code verification, and UI flows', () => {
  it('rejects prefilled bind_id from URL query, URL fragment, and postMessage (including nested objects and bare 22-char strings)', () => {
    expect(inspectLocationForPrefill({ search: '?bind_id=abc123', hash: '' })).toEqual({
      rejected: true,
      sources: ['query'],
    });
    expect(inspectLocationForPrefill({ search: '', hash: '#bind_id=abc123' })).toEqual({
      rejected: true,
      sources: ['fragment'],
    });
    expect(inspectLocationForPrefill({ search: '', hash: '#dGVzdC1iaW5kLWlkLTEyMzQ' })).toEqual({
      rejected: true,
      sources: ['fragment'],
    });
    expect(inspectLocationForPrefill({ search: '', hash: '' })).toEqual({
      rejected: false,
      sources: [],
    });

    expect(isSuspiciousPostMessage({ bind_id: 'abc' })).toBe(true);
    expect(isSuspiciousPostMessage({ payload: { nested: { bind_id: 'abc' } } })).toBe(true);
    expect(isSuspiciousPostMessage([{ locator_4: '1234' }])).toBe(true);
    expect(isSuspiciousPostMessage('dGVzdC1iaW5kLWlkLTEyMzQ')).toBe(true);
    expect(isSuspiciousPostMessage('bind_id=abc')).toBe(true);
    expect(isSuspiciousPostMessage({ hello: 'world' })).toBe(false);

    const rejected: string[] = [];
    window.history.replaceState(null, '', '/?bind_id=evil#locator_4=1234');
    const cleanup = installPrefillGuard((src) => rejected.push(src));
    try {
      expect(rejected).toEqual(['query', 'fragment']);
      expect(window.location.search).toBe('');
      expect(window.location.hash).toBe('');

      window.dispatchEvent(
        new MessageEvent('message', {
          origin: 'https://attacker.example',
          data: { wrapper: { bind_id: 'evil-bind' } },
        }),
      );
      expect(rejected).toContain('postMessage');
    } finally {
      cleanup();
    }
  });

  it('recomputes tab_code locally and rejects tab_code and locator_4 mismatches in beginClaimChallenge (M4)', async () => {
    const bindId = 'dGVzdC1iaW5kLWlkLTEyMzQ';
    const consoleKeyFp = '28e263695ae4b6ae394b366193d827c923a619f95e97daa35d218aede9f6e504';
    const realTabCode = await computeTabCode(bindId, hexToBytes(consoleKeyFp));

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            challenge_id: '550e8400-e29b-41d4-a716-446655440000',
            webauthn_options: { challenge: 'abc' },
            locator_4: '4821',
            brand_name: 'iBUYPOWER',
            console_key_fp: consoleKeyFp,
            tab_code: 'FFFF-0000',
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            challenge_id: '550e8400-e29b-41d4-a716-446655440000',
            webauthn_options: { challenge: 'abc' },
            locator_4: '9999', // mismatched locator_4!
            brand_name: 'iBUYPOWER',
            console_key_fp: consoleKeyFp,
            tab_code: realTabCode,
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            challenge_id: '550e8400-e29b-41d4-a716-446655440000',
            webauthn_options: { challenge: 'abc' },
            locator_4: '4821',
            brand_name: 'iBUYPOWER',
            console_key_fp: consoleKeyFp,
            tab_code: realTabCode,
          }),
          { status: 200 },
        ),
      );

    const api = createRepApiClient({
      baseUrl: 'https://api.hellonexus.com',
      fetchImpl: fetchMock,
      getToken: async () => 'jwt-token',
    });

    await expect(api.beginClaimChallenge('4821', bindId)).rejects.toThrow(/tab_code mismatch/);
    await expect(api.beginClaimChallenge('4821', bindId)).rejects.toThrow(/locator_4 mismatch/);

    const ok = await api.beginClaimChallenge('4821', bindId);
    expect(ok.local_tab_code).toBe(realTabCode);
    const lastInit = fetchMock.mock.calls[2][1];
    expect(lastInit?.credentials).toBe('include');
    expect((lastInit?.headers as Record<string, string>)['X-Nexus-Assist']).toBe('1');
  });

  it('displays confirmation before WebAuthn (without invoking credentials.get early), confirms with passkey, and cancels claimed session', async () => {
    const credentialsGetSpy = vi.fn();
    Object.defineProperty(navigator, 'credentials', {
      configurable: true,
      value: { get: credentialsGetSpy, create: vi.fn() },
    });

    const authSpy = vi.spyOn(webauthn, 'runWebAuthnAuthentication').mockResolvedValue({
      id: 'pk-1',
      rawId: 'pk-1',
      type: 'public-key',
      response: {
        clientDataJSON: 'cdj',
        authenticatorData: 'ad',
        signature: 'sig',
      },
      clientExtensionResults: {},
    });

    const verifyClaimAssertion = vi.fn().mockResolvedValue({
      status: 'claimed',
      session_id: '550e8400-e29b-41d4-a716-446655440000',
      locator_4: '4821',
      brand_id: 'ibuypower',
      expires_at: 9999999999,
    });
    const cancelClaimedSession = vi.fn().mockResolvedValue({ status: 'ended' });

    const mockApi = {
      beginClaimChallenge: vi.fn().mockResolvedValue({
        challenge_id: '550e8400-e29b-41d4-a716-446655440000',
        webauthn_options: {
          challenge: bytesToBase64Url(new Uint8Array(32).fill(1)),
          rpId: window.location.hostname,
          userVerification: 'required',
        },
        locator_4: '4821',
        brand_name: 'iBUYPOWER',
        console_key_fp: '28e263695ae4b6ae394b366193d827c923a619f95e97daa35d218aede9f6e504',
        tab_code: 'A3F9-04C2',
        local_tab_code: 'A3F9-04C2',
      }),
      verifyClaimAssertion,
      cancelClaimedSession,
    } as unknown as RepApiClient;

    try {
      render(
        <I18nProvider initialLanguage="en" initialTranslations={enTranslations}>
          <ClaimTab api={mockApi} prefillRejectedSources={['query']} />
        </I18nProvider>,
      );

      expect(screen.getByText(/Use only your own local console tab/i)).toBeInTheDocument();
      expect(screen.getByText(/Prefilled claim parameters rejected/i)).toBeInTheDocument();

      fireEvent.input(screen.getByLabelText(/4-digit locator/i), { target: { value: '4821' } });
      fireEvent.input(screen.getByLabelText(/Console Bind ID/i), {
        target: { value: 'dGVzdC1iaW5kLWlkLTEyMzQ' },
      });
      fireEvent.click(screen.getByRole('button', { name: /Prepare claim/i }));

      await waitFor(() => {
        expect(screen.getByTestId('claim-tab-code')).toHaveTextContent('A3F9-04C2');
        expect(screen.getByTestId('claim-locator4')).toHaveTextContent('4821');
        expect(screen.getByTestId('claim-brand-name')).toHaveTextContent('iBUYPOWER');
      });

      // Weak test #3 fix: WebAuthn MUST NOT be invoked before clicking "Confirm with passkey"
      expect(authSpy).not.toHaveBeenCalled();
      expect(credentialsGetSpy).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole('button', { name: /Confirm and verify with passkey/i }));
      await waitFor(() => {
        expect(authSpy).toHaveBeenCalledTimes(1);
        expect(verifyClaimAssertion).toHaveBeenCalledWith(
          '550e8400-e29b-41d4-a716-446655440000',
          expect.objectContaining({ id: 'pk-1' }),
        );
      });

      fireEvent.click(screen.getByRole('button', { name: /Cancel claimed session/i }));
      await waitFor(() => {
        expect(cancelClaimedSession).toHaveBeenCalledWith('550e8400-e29b-41d4-a716-446655440000');
      });
    } finally {
      authSpy.mockRestore();
    }
  });

  it('renders PC proof accurately, fetches missing conflictWithDeviceId when filtered (L2), and approves conflict', async () => {
    const activeDev: AssistDevice = {
      id: 'dev-1',
      brandId: 'ibuypower',
      deviceKeyFp: 'a'.repeat(64),
      bindingGeneration: 1,
      proofLevel: 2, // level 2 self-reported MUST NOT show as attested (H2)
      smbiosManufacturer: 'iBUYPOWER',
      smbiosModel: 'Y70 Touch',
      smbiosSerial: 'SN-100',
      serialProof: 'self_reported',
      enrollmentStatus: 'active',
      conflictWithDeviceId: null,
      approvedByAccountId: null,
      approvedAt: null,
      firstSeenAt: '2026-12-01T00:00:00Z',
      lastSeenAt: '2026-12-15T00:00:00Z',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-15T00:00:00Z',
    };
    const conflictDev: AssistDevice = {
      ...activeDev,
      id: 'dev-2',
      deviceKeyFp: 'b'.repeat(64),
      proofLevel: 1,
      enrollmentStatus: 'pending_conflict_approval',
      conflictWithDeviceId: 'dev-1',
    };

    const approveConflict = vi.fn().mockResolvedValue({ ...conflictDev, enrollmentStatus: 'active' });
    const getDevice = vi.fn().mockResolvedValue(activeDev);
    const listDevices = vi
      .fn()
      .mockResolvedValueOnce([activeDev, conflictDev])
      .mockResolvedValue([conflictDev]);

    const mockApi = {
      listDevices,
      getDevice,
      approveDeviceConflict: approveConflict,
      rejectDeviceConflict: vi.fn(),
      blockDevice: vi.fn(),
    } as unknown as RepApiClient;

    render(
      <I18nProvider initialLanguage="en" initialTranslations={enTranslations}>
        <DevicesAdminTab api={mockApi} />
      </I18nProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('device-proof-dev-1')).toHaveTextContent(
        'PC proof: manufacturer string (self-reported) (iBUYPOWER Y70 Touch)',
      );
      expect(screen.getByTestId('device-conflict-dev-2')).toHaveTextContent('dev-1');
    });

    // Switch filter to pending_conflict_approval -> list excludes dev-1, must fetch dev-1 via getDevice (L2)
    fireEvent.change(screen.getByLabelText(/Filter devices by status/i), {
      target: { value: 'pending_conflict_approval' },
    });

    await waitFor(() => {
      expect(getDevice).toHaveBeenCalledWith('dev-1');
      expect(screen.getByTestId('device-conflict-dev-2')).toHaveTextContent('a'.repeat(64));
    });

    fireEvent.click(screen.getByRole('button', { name: /Approve conflict/i }));
    await waitFor(() => {
      expect(approveConflict).toHaveBeenCalledWith('dev-2');
    });
  });

  it('covers RepApp signed-out prefill warning (L4), first-passkey enrollment, step-up, and sign-out', async () => {
    window.history.replaceState(null, '', '/?bind_id=prefilled-attack');
    const regSpy = vi.spyOn(webauthn, 'runWebAuthnRegistration').mockResolvedValue({
      id: 'new-pk',
      rawId: 'new-pk',
      type: 'public-key',
      response: { clientDataJSON: 'cdj', attestationObject: 'att' },
      clientExtensionResults: {},
    });

    let currentAccount: { accountId: string; email: string } | null = null;
    const authBackend = {
      getAccount: vi.fn(async () => currentAccount),
      logout: vi.fn(async () => {
        currentAccount = null;
      }),
    } as unknown as AuthBackend;

    let passkeys: PublicPasskeySummary[] = [];
    let hasAssistSession = false;
    const api = {
      listPasskeys: vi.fn(async () => passkeys),
      getBrand: vi.fn(async () => {
        if (!hasAssistSession) throw new Error('Step-up required');
        return {
          id: 'ibuypower',
          displayName: 'iBUYPOWER',
          status: 'active',
          allowedEmailDomains: ['ibuypower.com'],
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
        };
      }),
      beginPasskeyRegistration: vi.fn(async () => ({
        challengeId: 'chal-1',
        options: {
          challenge: bytesToBase64Url(new Uint8Array(32).fill(2)),
          rp: { name: 'Nexus Assist', id: window.location.hostname },
          user: { id: bytesToBase64Url(new Uint8Array(16).fill(3)), name: 'rep@ibp.test', displayName: 'Rep' },
          pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
        },
      })),
      finishPasskeyRegistration: vi.fn(async () => {
        passkeys = [
          {
            id: 'pk-1',
            credentialId: 'cred-1',
            deviceType: 'platform',
            backedUp: true,
            label: 'Work Laptop',
            lastUsedAt: null,
            createdAt: '2026-12-15T00:00:00Z',
          },
        ];
        return passkeys[0];
      }),
      createAssistSessionWithPasskey: vi.fn(async () => {
        hasAssistSession = true;
        return {
          kind: 'session',
          sessionId: 'sess-1',
          passkeyId: 'pk-1',
          verifiedAt: '2026-12-15T00:00:00Z',
          expiresAt: '2026-12-15T08:00:00Z',
        };
      }),
      logoutAssistSession: vi.fn(async () => ({ ok: true })),
    } as unknown as RepApiClient;

    try {
      // 1. Signed-out view shows prefill rejection warning immediately (L4)
      const first = render(
        <I18nProvider initialLanguage="en" initialTranslations={enTranslations}>
          <RepApp authBackend={authBackend} apiClient={api} />
        </I18nProvider>,
      );
      await waitFor(() => {
        expect(screen.getByText(/Prefilled claim parameters rejected/i)).toBeInTheDocument();
        expect(screen.getByText(/Sign in with your Nexus account/i)).toBeInTheDocument();
      });
      first.unmount();

      // 2. Signed-in with 0 passkeys -> enroll first passkey -> step-up -> tabs -> sign-out
      currentAccount = { accountId: 'acc-1', email: 'rep@ibp.test' };
      render(
        <I18nProvider initialLanguage="en" initialTranslations={enTranslations}>
          <RepApp authBackend={authBackend} apiClient={api} />
        </I18nProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText(/Enroll your Remote Assist passkey/i)).toBeInTheDocument();
      });

      fireEvent.input(screen.getByLabelText(/Enrollment token/i), { target: { value: 'tok-123' } });
      fireEvent.click(screen.getByRole('button', { name: /Register passkey/i }));

      await waitFor(() => {
        expect(screen.getByText(/Passkey verification required/i)).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: /Verify with passkey/i }));

      await waitFor(() => {
        expect(screen.getByRole('tab', { name: /Claim/i })).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: /Sign out/i }));
      await waitFor(() => {
        expect(api.logoutAssistSession).toHaveBeenCalled();
        expect(authBackend.logout).toHaveBeenCalled();
        expect(screen.getByText(/Sign in with your Nexus account/i)).toBeInTheDocument();
      });
    } finally {
      regSpy.mockRestore();
      window.history.replaceState(null, '', '/');
    }
  });

  it('covers RepsAdminTab, AuditTab, and PasskeysTab interactions', async () => {
    const reps: AssistRepMembership[] = [
      {
        id: 'mem-1',
        accountId: 'acc-invited',
        brandId: 'ibuypower',
        role: 'specialist',
        status: 'invited',
        invitedByAccountId: 'acc-owner',
        approvedByAccountId: null,
        approvedAt: null,
        suspendedAt: null,
        suspendedReason: null,
        claimLockedUntil: null,
        createdAt: '2026-12-15T00:00:00Z',
        updatedAt: '2026-12-15T00:00:00Z',
      },
    ];
    const auditEvents: AssistAuditEvent[] = [
      {
        id: 'ev-1',
        brandId: 'ibuypower',
        seq: '1',
        eventType: 'rep.approved',
        actorAccountId: 'acc-owner',
        targetId: 'mem-1',
        payload: {},
        prevHash: '0'.repeat(64),
        entryHash: 'f'.repeat(64),
        createdAt: '2026-12-15T00:00:00Z',
      },
    ];
    const passkeys: PublicPasskeySummary[] = [
      {
        id: 'pk-1',
        credentialId: 'cred-1',
        deviceType: 'platform',
        backedUp: true,
        label: 'Primary',
        lastUsedAt: null,
        createdAt: '2026-12-15T00:00:00Z',
      },
      {
        id: 'pk-2',
        credentialId: 'cred-2',
        deviceType: 'cross-platform',
        backedUp: false,
        label: 'Security Key',
        lastUsedAt: null,
        createdAt: '2026-12-15T00:00:00Z',
      },
    ];

    const regSpy = vi.spyOn(webauthn, 'runWebAuthnRegistration').mockResolvedValue({
      id: 'pk-3',
      rawId: 'pk-3',
      type: 'public-key',
      response: { clientDataJSON: 'cdj', attestationObject: 'att' },
      clientExtensionResults: {},
    });

    const api = {
      listReps: vi.fn().mockResolvedValue(reps),
      inviteRep: vi.fn().mockResolvedValue({
        membership: reps[0],
        enrollmentToken: 'enroll-xyz',
        enrollmentExpiresAt: '2026-12-16T00:00:00Z',
      }),
      approveRep: vi.fn().mockResolvedValue({ ...reps[0], status: 'approved' }),
      issueEnrollmentLink: vi.fn().mockResolvedValue({
        membershipId: 'mem-1',
        enrollmentToken: 'reissued-xyz',
        enrollmentExpiresAt: '2026-12-16T00:00:00Z',
      }),
      suspendRep: vi.fn().mockResolvedValue({ ...reps[0], status: 'suspended' }),
      listAudit: vi.fn().mockResolvedValue(auditEvents),
      verifyAudit: vi.fn().mockResolvedValue({
        valid: true,
        checkedCount: 1,
        headSeq: '1',
        headHash: 'f'.repeat(64),
      }),
      obtainStepUpToken: vi.fn().mockResolvedValue('step-up-token'),
      beginPasskeyRegistration: vi.fn().mockResolvedValue({
        challengeId: 'c-2',
        options: {
          challenge: bytesToBase64Url(new Uint8Array(32).fill(4)),
          rp: { name: 'Nexus Assist', id: window.location.hostname },
          user: { id: bytesToBase64Url(new Uint8Array(16).fill(5)), name: 'rep', displayName: 'Rep' },
          pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
        },
      }),
      finishPasskeyRegistration: vi.fn().mockResolvedValue(passkeys[0]),
      revokePasskey: vi.fn().mockResolvedValue({ ok: true }),
    } as unknown as RepApiClient;

    const onPasskeysChanged = vi.fn().mockResolvedValue(undefined);

    try {
      // RepsAdminTab
      const repsView = render(
        <I18nProvider initialLanguage="en" initialTranslations={enTranslations}>
          <RepsAdminTab api={api} />
        </I18nProvider>,
      );
      await waitFor(() => {
        expect(screen.getByTestId('rep-row-mem-1')).toBeInTheDocument();
      });
      fireEvent.input(screen.getByLabelText(/Account UUID/i), { target: { value: 'acc-new' } });
      fireEvent.click(screen.getByRole('button', { name: /Invite rep/i }));
      await waitFor(() => expect(api.inviteRep).toHaveBeenCalledWith('acc-new', 'specialist'));
      fireEvent.click(screen.getByRole('button', { name: /Approve/i }));
      await waitFor(() => expect(api.approveRep).toHaveBeenCalledWith('mem-1'));
      fireEvent.click(screen.getByRole('button', { name: /Suspend/i }));
      await waitFor(() => expect(api.suspendRep).toHaveBeenCalledWith('mem-1', undefined));
      repsView.unmount();

      // AuditTab
      const auditView = render(
        <I18nProvider initialLanguage="en" initialTranslations={enTranslations}>
          <AuditTab api={api} />
        </I18nProvider>,
      );
      await waitFor(() => {
        expect(screen.getByText(/#1 rep\.approved/)).toBeInTheDocument();
      });
      fireEvent.click(screen.getByRole('button', { name: /Verify chain/i }));
      await waitFor(() => {
        expect(screen.getByText(/Audit chain verified \(1 events\)/i)).toBeInTheDocument();
      });
      auditView.unmount();

      // PasskeysTab
      render(
        <I18nProvider initialLanguage="en" initialTranslations={enTranslations}>
          <PasskeysTab
            api={api}
            accountId="acc-1"
            passkeys={passkeys}
            onPasskeysChanged={onPasskeysChanged}
          />
        </I18nProvider>,
      );
      fireEvent.click(screen.getByRole('button', { name: /Register additional passkey/i }));
      await waitFor(() => expect(api.finishPasskeyRegistration).toHaveBeenCalled());
      const revokeButtons = screen.getAllByRole('button', { name: /Revoke/i });
      fireEvent.click(revokeButtons[0]);
      await waitFor(() => expect(api.revokePasskey).toHaveBeenCalledWith('pk-1'));
    } finally {
      regSpy.mockRestore();
    }
  });
});
