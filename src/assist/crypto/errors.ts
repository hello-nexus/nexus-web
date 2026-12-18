export type AssistCryptoErrorCode =
  | 'INVALID_INPUT'
  | 'UNSUPPORTED_ENGINE'
  | 'CPACE_ABORT'
  | 'SESSION_CONSUMED'
  | 'AEAD_FROZEN'
  | 'AEAD_FRAME_INVALID'
  | 'AEAD_COUNTER_MISMATCH'
  | 'AEAD_LIMIT_EXCEEDED'
  | 'AEAD_AUTH_FAILED';

export class AssistCryptoError extends Error {
  readonly code: AssistCryptoErrorCode;

  constructor(code: AssistCryptoErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'AssistCryptoError';
    this.code = code;
  }
}
