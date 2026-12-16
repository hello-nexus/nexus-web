// Zero-dependency WebAuthn browser credential helpers matching
// @simplewebauthn/server JSON request/response shapes.

import { base64UrlToBytes, bytesToBase64Url } from './encoding';

export interface WebAuthnCredentialDescriptorJSON {
  id: string;
  type: PublicKeyCredentialType;
  transports?: AuthenticatorTransport[];
}

export interface WebAuthnRegistrationOptionsJSON {
  challenge: string;
  rp: { name: string; id?: string };
  user: { id: string; name: string; displayName: string };
  pubKeyCredParams: PublicKeyCredentialParameters[];
  timeout?: number;
  excludeCredentials?: WebAuthnCredentialDescriptorJSON[];
  authenticatorSelection?: AuthenticatorSelectionCriteria;
  attestation?: AttestationConveyancePreference;
}

export interface WebAuthnAuthenticationOptionsJSON {
  challenge: string;
  timeout?: number;
  rpId?: string;
  allowCredentials?: WebAuthnCredentialDescriptorJSON[];
  userVerification?: UserVerificationRequirement;
}

export interface WebAuthnRegistrationResponseJSON {
  id: string;
  rawId: string;
  type: 'public-key';
  response: {
    clientDataJSON: string;
    attestationObject: string;
    transports?: AuthenticatorTransport[];
  };
  authenticatorAttachment?: string;
  clientExtensionResults: AuthenticationExtensionsClientOutputs;
}

export interface WebAuthnAuthenticationResponseJSON {
  id: string;
  rawId: string;
  type: 'public-key';
  response: {
    clientDataJSON: string;
    authenticatorData: string;
    signature: string;
    userHandle?: string;
  };
  authenticatorAttachment?: string;
  clientExtensionResults: AuthenticationExtensionsClientOutputs;
}

export function isWebAuthnSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.credentials !== 'undefined' &&
    typeof navigator.credentials.create === 'function' &&
    typeof navigator.credentials.get === 'function'
  );
}

function assertExactRpId(rpId: string | undefined, label: string): string {
  const expected = window.location.hostname.toLowerCase();
  if (!rpId || rpId.toLowerCase() !== expected) {
    throw new Error(
      `WebAuthn ${label} rpId "${rpId ?? ''}" does not match exact origin host "${expected}"`,
    );
  }
  return expected;
}

function assertRequiredUserVerification(
  uv: UserVerificationRequirement | undefined,
  label: string,
): 'required' {
  if (uv !== undefined && uv !== 'required') {
    throw new Error(`WebAuthn ${label} must enforce userVerification "required" (got "${uv}")`);
  }
  return 'required';
}

export async function runWebAuthnRegistration(
  options: WebAuthnRegistrationOptionsJSON,
): Promise<WebAuthnRegistrationResponseJSON> {
  if (!isWebAuthnSupported()) {
    throw new Error('WebAuthn passkeys are not supported in this browser');
  }
  const exactRpId = assertExactRpId(options.rp?.id, 'registration');
  const uv = assertRequiredUserVerification(
    options.authenticatorSelection?.userVerification,
    'registration',
  );
  const publicKey: PublicKeyCredentialCreationOptions = {
    challenge: base64UrlToBytes(options.challenge, 'registration.challenge'),
    rp: { ...options.rp, id: exactRpId },
    user: {
      id: base64UrlToBytes(options.user.id, 'registration.user.id'),
      name: options.user.name,
      displayName: options.user.displayName,
    },
    pubKeyCredParams: options.pubKeyCredParams,
    timeout: options.timeout,
    excludeCredentials: options.excludeCredentials?.map((c) => ({
      id: base64UrlToBytes(c.id, 'excludeCredentials.id'),
      type: c.type,
      transports: c.transports,
    })),
    authenticatorSelection: {
      ...options.authenticatorSelection,
      userVerification: uv,
    },
    attestation: options.attestation,
  };

  const cred = (await navigator.credentials.create({ publicKey })) as PublicKeyCredential | null;
  if (!cred) {
    throw new Error('Passkey registration was cancelled');
  }
  const resp = cred.response as AuthenticatorAttestationResponse;
  const transports =
    typeof resp.getTransports === 'function'
      ? (resp.getTransports() as AuthenticatorTransport[])
      : undefined;

  return {
    id: cred.id,
    rawId: bytesToBase64Url(new Uint8Array(cred.rawId)),
    type: 'public-key',
    response: {
      clientDataJSON: bytesToBase64Url(new Uint8Array(resp.clientDataJSON)),
      attestationObject: bytesToBase64Url(new Uint8Array(resp.attestationObject)),
      ...(transports ? { transports } : {}),
    },
    ...(cred.authenticatorAttachment ? { authenticatorAttachment: cred.authenticatorAttachment } : {}),
    clientExtensionResults: cred.getClientExtensionResults(),
  };
}

export async function runWebAuthnAuthentication(
  options: WebAuthnAuthenticationOptionsJSON,
): Promise<WebAuthnAuthenticationResponseJSON> {
  if (!isWebAuthnSupported()) {
    throw new Error('WebAuthn passkeys are not supported in this browser');
  }
  const exactRpId = assertExactRpId(options.rpId, 'authentication');
  const uv = assertRequiredUserVerification(options.userVerification, 'authentication');
  const publicKey: PublicKeyCredentialRequestOptions = {
    challenge: base64UrlToBytes(options.challenge, 'authentication.challenge'),
    timeout: options.timeout,
    rpId: exactRpId,
    allowCredentials: options.allowCredentials?.map((c) => ({
      id: base64UrlToBytes(c.id, 'allowCredentials.id'),
      type: c.type,
      transports: c.transports,
    })),
    userVerification: uv,
  };

  const cred = (await navigator.credentials.get({ publicKey })) as PublicKeyCredential | null;
  if (!cred) {
    throw new Error('Passkey verification was cancelled');
  }
  const resp = cred.response as AuthenticatorAssertionResponse;
  const userHandle = resp.userHandle
    ? bytesToBase64Url(new Uint8Array(resp.userHandle))
    : undefined;

  return {
    id: cred.id,
    rawId: bytesToBase64Url(new Uint8Array(cred.rawId)),
    type: 'public-key',
    response: {
      clientDataJSON: bytesToBase64Url(new Uint8Array(resp.clientDataJSON)),
      authenticatorData: bytesToBase64Url(new Uint8Array(resp.authenticatorData)),
      signature: bytesToBase64Url(new Uint8Array(resp.signature)),
      ...(userHandle ? { userHandle } : {}),
    },
    ...(cred.authenticatorAttachment ? { authenticatorAttachment: cred.authenticatorAttachment } : {}),
    clientExtensionResults: cred.getClientExtensionResults(),
  };
}
