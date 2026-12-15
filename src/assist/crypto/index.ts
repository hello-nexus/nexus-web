// Public production API for Nexus Assist v3 crypto core.
// Does NOT expose CPace scalar overrides, generator g, shared point K,
// raw ISK bytes, or ephemeral private keys.

export { AssistCryptoError } from './errors.ts';
export type { AssistCryptoErrorCode } from './errors.ts';

export {
  ASSIST_PROTOCOL_VERSION,
  AssistDir,
  AssistLeg,
  CPACE_DRAFT_VERSION,
  ascii,
  bytesToHex,
  concatBytes,
  constantTimeEqual,
  copyBytes,
  hexToBytes,
  isAllZero,
  lv16,
  lv8,
  sha256,
  sha512,
  u16be,
  u32be,
  u64be,
  u8,
  utf8,
  wipeBytes,
} from './encoding.ts';

export {
  probeX25519Support,
  startCPaceInitiator,
  startCPaceResponder,
  x25519ScalarMultVfy,
} from './cpace.ts';
export type { CPaceSession, CPaceStartParams } from './cpace.ts';

export {
  buildChannelId,
  buildClientInitSigMessage,
  buildConsoleSigMessage,
  buildDeviceSigMessage,
  buildInitiatorAd,
  buildResponderAd,
  buildResumptionInitMacMessage,
  buildServerCPaceSigMessage,
  computeInitTranscriptHash,
  computeResumptionInitMac,
  computeResumptionTranscriptHash,
  computeTabCode,
  computeTranscriptHash,
  verifyResumptionInitMac,
} from './transcript.ts';
export type {
  ChannelIdParams,
  InitTranscriptParams,
  InitiatorAdParams,
  ResponderAdParams,
  ResumptionInitMacParams,
  ResumptionTranscriptParams,
  TranscriptParams,
} from './transcript.ts';

export {
  computeKeyConfirmationA,
  computeKeyConfirmationB,
  computeResumptionKeyConfirmationA,
  computeResumptionKeyConfirmationB,
  deriveInitialSessionKeys,
  startResumptionEphemeral,
  verifyKeyConfirmationA,
  verifyKeyConfirmationB,
  verifyResumptionKeyConfirmationA,
  verifyResumptionKeyConfirmationB,
} from './keySchedule.ts';
export type { EpochSessionKeys, ResumptionEphemeral } from './keySchedule.ts';

export {
  AEAD_NONCE_BYTES,
  AEAD_OVERHEAD_BYTES,
  AEAD_TAG_BYTES,
  AssistAeadChannel,
  MAX_APP_BYTES_PER_KEY,
  MAX_APP_FRAMES_PER_KEY,
  MAX_BYTES_PER_KEY,
  MAX_FRAME_BYTES,
  MAX_FRAME_PLAINTEXT_BYTES,
  MAX_FRAMES_PER_KEY,
  RESERVED_REKEY_BYTES,
  RESERVED_REKEY_FRAMES,
  buildAeadAad,
  buildAeadNonce,
} from './aead.ts';
export type { AssistAeadChannelParams, SealOptions } from './aead.ts';
