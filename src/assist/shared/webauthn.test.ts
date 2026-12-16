import { afterEach, describe, expect, it, vi } from 'vitest';
import { bytesToBase64Url } from './encoding';
import {
  runWebAuthnAuthentication,
  runWebAuthnRegistration,
  type WebAuthnAuthenticationOptionsJSON,
  type WebAuthnRegistrationOptionsJSON,
} from './webauthn';

const CHALLENGE_B64 = bytesToBase64Url(new Uint8Array(32).fill(0x42));
const USER_ID_B64 = bytesToBase64Url(new Uint8Array(16).fill(0x11));

function installMockCredentials(impl: {
  create?: (opts: CredentialCreationOptions) => Promise<Credential | null>;
  get?: (opts: CredentialRequestOptions) => Promise<Credential | null>;
}) {
  Object.defineProperty(window, 'PublicKeyCredential', {
    configurable: true,
    value: function PublicKeyCredential() {},
  });
  Object.defineProperty(navigator, 'credentials', {
    configurable: true,
    value: {
      create: impl.create ?? vi.fn(),
      get: impl.get ?? vi.fn(),
    },
  });
}

describe('WebAuthn client helpers (rpId exact host and userVerification required enforcement)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('enforces exact hostname rp.id and userVerification: required during registration', async () => {
    const createSpy = vi.fn().mockResolvedValue({
      id: 'cred-1',
      rawId: new Uint8Array([1, 2, 3]).buffer,
      type: 'public-key',
      authenticatorAttachment: 'platform',
      response: {
        clientDataJSON: new Uint8Array([4, 5]).buffer,
        attestationObject: new Uint8Array([6, 7]).buffer,
        getTransports: () => ['internal'],
      },
      getClientExtensionResults: () => ({}),
    });
    installMockCredentials({ create: createSpy });

    const host = window.location.hostname;
    const baseOpts: WebAuthnRegistrationOptionsJSON = {
      challenge: CHALLENGE_B64,
      rp: { name: 'Nexus Assist', id: host },
      user: { id: USER_ID_B64, name: 'rep@brand.test', displayName: 'Rep' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
    };

    const result = await runWebAuthnRegistration(baseOpts);
    expect(result.id).toBe('cred-1');
    expect(result.response.transports).toEqual(['internal']);
    const passed = createSpy.mock.calls[0][0] as CredentialCreationOptions;
    expect(passed.publicKey?.rp.id).toBe(host);
    expect(passed.publicKey?.authenticatorSelection?.userVerification).toBe('required');

    // Reject parent domain / mismatched rp.id
    await expect(
      runWebAuthnRegistration({ ...baseOpts, rp: { name: 'Nexus', id: 'hellonexus.com' } }),
    ).rejects.toThrow(/rpId/);

    // Reject missing rp.id
    await expect(
      runWebAuthnRegistration({ ...baseOpts, rp: { name: 'Nexus' } }),
    ).rejects.toThrow(/rpId/);

    // Reject discouraged / preferred userVerification
    await expect(
      runWebAuthnRegistration({
        ...baseOpts,
        authenticatorSelection: { userVerification: 'discouraged' },
      }),
    ).rejects.toThrow(/userVerification/);
    await expect(
      runWebAuthnRegistration({
        ...baseOpts,
        authenticatorSelection: { userVerification: 'preferred' },
      }),
    ).rejects.toThrow(/userVerification/);

    // Reject cancelled registration
    installMockCredentials({ create: vi.fn().mockResolvedValue(null) });
    await expect(runWebAuthnRegistration(baseOpts)).rejects.toThrow(/cancelled/);
  });

  it('enforces exact hostname rpId and userVerification: required during authentication', async () => {
    const getSpy = vi.fn().mockResolvedValue({
      id: 'cred-1',
      rawId: new Uint8Array([1, 2, 3]).buffer,
      type: 'public-key',
      response: {
        clientDataJSON: new Uint8Array([4, 5]).buffer,
        authenticatorData: new Uint8Array([6, 7]).buffer,
        signature: new Uint8Array([8, 9]).buffer,
        userHandle: new Uint8Array([10]).buffer,
      },
      getClientExtensionResults: () => ({}),
    });
    installMockCredentials({ get: getSpy });

    const host = window.location.hostname;
    const baseOpts: WebAuthnAuthenticationOptionsJSON = {
      challenge: CHALLENGE_B64,
      rpId: host,
      userVerification: 'required',
    };

    const result = await runWebAuthnAuthentication(baseOpts);
    expect(result.id).toBe('cred-1');
    expect(result.response.userHandle).toBeDefined();
    const passed = getSpy.mock.calls[0][0] as CredentialRequestOptions;
    expect(passed.publicKey?.rpId).toBe(host);
    expect(passed.publicKey?.userVerification).toBe('required');

    // Reject parent domain / mismatched rpId
    await expect(
      runWebAuthnAuthentication({ ...baseOpts, rpId: 'hellonexus.com' }),
    ).rejects.toThrow(/rpId/);

    // Reject missing rpId
    await expect(
      runWebAuthnAuthentication({ challenge: CHALLENGE_B64 }),
    ).rejects.toThrow(/rpId/);

    // Reject discouraged / preferred userVerification
    await expect(
      runWebAuthnAuthentication({ ...baseOpts, userVerification: 'discouraged' }),
    ).rejects.toThrow(/userVerification/);
    await expect(
      runWebAuthnAuthentication({ ...baseOpts, userVerification: 'preferred' }),
    ).rejects.toThrow(/userVerification/);

    // Reject cancelled authentication
    installMockCredentials({ get: vi.fn().mockResolvedValue(null) });
    await expect(runWebAuthnAuthentication(baseOpts)).rejects.toThrow(/cancelled/);
  });
});
