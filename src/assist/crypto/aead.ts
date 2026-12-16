// Dedicated AES-256-GCM AEAD framing layer for Nexus Assist v3.
// Spec: Nexus Assist Handshake & Lease Spec v3 Section 3.8.
//
// Independent of src/api/relayCrypto.ts (Pair remote). Enforces non-empty AAD,
// strict nonce layout, exact sequential counters on both ends, serialized
// send/receive queues, per-key frame/byte limits with rekey headroom, and
// fail-closed freeze on any error.

import {
  ASSIST_PROTOCOL_VERSION,
  AssistDir,
  AssistLeg,
  ascii,
  concatBytes,
  copyBytes,
  lv16,
  u16be,
  u32be,
  u8,
  utf8,
  wipeBytes,
} from './encoding.ts';
import { AssistCryptoError } from './errors.ts';

export const AEAD_NONCE_BYTES = 12;
export const AEAD_TAG_BYTES = 16;
export const AEAD_OVERHEAD_BYTES = AEAD_NONCE_BYTES + AEAD_TAG_BYTES; // 28
export const MAX_FRAME_BYTES = 262_144; // 256 KiB
export const MAX_FRAME_PLAINTEXT_BYTES = MAX_FRAME_BYTES - AEAD_OVERHEAD_BYTES; // 262,116
export const MAX_FRAMES_PER_KEY = 16_777_216; // 2^24
export const MAX_BYTES_PER_KEY = 68_719_476_736; // 2^36 (64 GiB)
export const RESERVED_REKEY_FRAMES = 1;
export const RESERVED_REKEY_BYTES = 256;
export const MAX_APP_FRAMES_PER_KEY = MAX_FRAMES_PER_KEY - RESERVED_REKEY_FRAMES;
export const MAX_APP_BYTES_PER_KEY = MAX_BYTES_PER_KEY - RESERVED_REKEY_BYTES;

const LABEL_AEAD = ascii('nexus-assist-aead-v3');
const VERSION_U16 = u16be(ASSIST_PROTOCOL_VERSION);

function assertValidLeg(leg: AssistLeg): void {
  if (leg !== AssistLeg.REST && leg !== AssistLeg.LIVE) {
    throw new AssistCryptoError('INVALID_INPUT', `Invalid AssistLeg: ${String(leg)}`);
  }
}

function assertValidDir(dir: AssistDir): void {
  if (dir !== AssistDir.HOST_TO_CLIENT && dir !== AssistDir.CLIENT_TO_HOST) {
    throw new AssistCryptoError('INVALID_INPUT', `Invalid AssistDir: ${String(dir)}`);
  }
}

export function buildAeadAad(
  sessionId: string,
  leg: AssistLeg,
  dir: AssistDir,
  epoch: number,
): Uint8Array<ArrayBuffer> {
  if (!sessionId) {
    throw new AssistCryptoError('INVALID_INPUT', 'sessionId must be non-empty');
  }
  assertValidLeg(leg);
  assertValidDir(dir);
  if (!Number.isInteger(epoch) || epoch < 0 || epoch > 0xffff_ffff) {
    throw new AssistCryptoError('INVALID_INPUT', `Invalid AEAD epoch: ${epoch}`);
  }
  return concatBytes(
    LABEL_AEAD,
    VERSION_U16,
    lv16(utf8(sessionId)),
    u8(leg),
    u8(dir),
    u32be(epoch),
  );
}

export function buildAeadNonce(dir: AssistDir, counter: number): Uint8Array<ArrayBuffer> {
  assertValidDir(dir);
  if (!Number.isInteger(counter) || counter < 0 || counter >= MAX_FRAMES_PER_KEY) {
    throw new AssistCryptoError('AEAD_LIMIT_EXCEEDED', `AEAD counter out of bounds: ${counter}`);
  }
  const nonce = new Uint8Array(new ArrayBuffer(AEAD_NONCE_BYTES));
  nonce[0] = dir;
  // nonce[1..5] remain 0 (guaranteed since counter < 2^24)
  nonce[6] = (counter >>> 16) & 0xff;
  nonce[7] = (counter >>> 8) & 0xff;
  nonce[8] = counter & 0xff;
  // nonce[9..11] remain 0
  return nonce;
}

export interface AssistAeadChannelParams {
  sessionId: string;
  leg: AssistLeg;
  epoch: number;
  sendDir: AssistDir;
  recvDir: AssistDir;
  sendKey: CryptoKey;
  recvKey: CryptoKey;
}

export interface SealOptions {
  /**
   * Permits using the reserved 1-frame / 256-byte headroom on the REST leg
   * for the sealed `rekey_required` control message (Spec Section 3.8).
   */
  isRekeyControl?: boolean;
}

export class AssistAeadChannel {
  readonly sessionId: string;
  readonly leg: AssistLeg;
  readonly epoch: number;
  readonly sendDir: AssistDir;
  readonly recvDir: AssistDir;

  private readonly sendAad: Uint8Array<ArrayBuffer>;
  private readonly recvAad: Uint8Array<ArrayBuffer>;
  private sendKey: CryptoKey | null;
  private recvKey: CryptoKey | null;

  private sendCounter = 0;
  private recvCounter = 0;
  private bytesSent = 0;
  private bytesReceived = 0;
  private frozen = false;

  private sendQueue: Promise<void> = Promise.resolve();
  private recvQueue: Promise<void> = Promise.resolve();

  constructor(params: AssistAeadChannelParams) {
    assertValidLeg(params.leg);
    assertValidDir(params.sendDir);
    assertValidDir(params.recvDir);
    if (params.sendDir === params.recvDir) {
      throw new AssistCryptoError('INVALID_INPUT', 'sendDir and recvDir must be opposite directions');
    }

    this.sessionId = params.sessionId;
    this.leg = params.leg;
    this.epoch = params.epoch;
    this.sendDir = params.sendDir;
    this.recvDir = params.recvDir;
    this.sendAad = buildAeadAad(params.sessionId, params.leg, params.sendDir, params.epoch);
    this.recvAad = buildAeadAad(params.sessionId, params.leg, params.recvDir, params.epoch);
    this.sendKey = params.sendKey;
    this.recvKey = params.recvKey;
  }

  get isFrozen(): boolean {
    return this.frozen;
  }

  get nextSendCounter(): number {
    return this.sendCounter;
  }

  get expectedRecvCounter(): number {
    return this.recvCounter;
  }

  get totalBytesSent(): number {
    return this.bytesSent;
  }

  get totalBytesReceived(): number {
    return this.bytesReceived;
  }

  /**
   * True when application traffic has reached or would exceed the reserved
   * rekey headroom threshold on the send side.
   */
  get needsRekey(): boolean {
    return (
      this.sendCounter >= MAX_APP_FRAMES_PER_KEY ||
      this.bytesSent >= MAX_APP_BYTES_PER_KEY
    );
  }

  /**
   * True when the channel can seal a plaintext of `plaintextLength` bytes
   * without exceeding per-key frame or byte limits (respecting REST rekey
   * headroom unless `isRekeyControl` is true). Does not freeze the channel.
   */
  canSeal(plaintextLength: number, isRekeyControl = false): boolean {
    if (
      !Number.isInteger(plaintextLength) ||
      plaintextLength < 0 ||
      plaintextLength > MAX_FRAME_PLAINTEXT_BYTES
    ) {
      return false;
    }
    if (isRekeyControl && this.leg !== AssistLeg.REST) {
      return false;
    }
    if (this.frozen || !this.sendKey) {
      return false;
    }
    const allowHeadroom = isRekeyControl && this.leg === AssistLeg.REST;
    const frameCap = allowHeadroom ? MAX_FRAMES_PER_KEY : MAX_APP_FRAMES_PER_KEY;
    const byteCap = allowHeadroom ? MAX_BYTES_PER_KEY : MAX_APP_BYTES_PER_KEY;
    return this.sendCounter < frameCap && this.bytesSent + plaintextLength <= byteCap;
  }

  /**
   * Immediately freezes the channel and drops all CryptoKey references.
   * Subsequent seal/open calls reject with AEAD_FROZEN.
   */
  freeze(): void {
    this.frozen = true;
    this.sendKey = null;
    this.recvKey = null;
  }

  /**
   * Serialized AEAD seal. Copies plaintext synchronously before queuing so
   * concurrent callers encrypt strictly in counter order 0, 1, 2, ...
   * Any error freezes the channel fail-closed.
   */
  seal(plaintext: Uint8Array, options?: SealOptions): Promise<Uint8Array<ArrayBuffer>> {
    if (this.frozen || !this.sendKey) {
      return Promise.reject(new AssistCryptoError('AEAD_FROZEN', 'AEAD channel is frozen'));
    }
    if (plaintext.length > MAX_FRAME_PLAINTEXT_BYTES) {
      this.freeze();
      return Promise.reject(
        new AssistCryptoError(
          'AEAD_FRAME_INVALID',
          `Plaintext length ${plaintext.length} exceeds max ${MAX_FRAME_PLAINTEXT_BYTES}`,
        ),
      );
    }

    const ptCopy = copyBytes(plaintext);
    const isRekeyControl = options?.isRekeyControl === true;

    const task = this.sendQueue.then(async (): Promise<Uint8Array<ArrayBuffer>> => {
      try {
        if (this.frozen || !this.sendKey) {
          throw new AssistCryptoError('AEAD_FROZEN', 'AEAD channel is frozen');
        }

        const allowHeadroom = isRekeyControl && this.leg === AssistLeg.REST;
        const frameCap = allowHeadroom ? MAX_FRAMES_PER_KEY : MAX_APP_FRAMES_PER_KEY;
        const byteCap = allowHeadroom ? MAX_BYTES_PER_KEY : MAX_APP_BYTES_PER_KEY;

        if (this.sendCounter >= frameCap) {
          this.freeze();
          throw new AssistCryptoError('AEAD_LIMIT_EXCEEDED', 'AEAD send frame limit exceeded');
        }
        if (this.bytesSent + ptCopy.length > byteCap) {
          this.freeze();
          throw new AssistCryptoError('AEAD_LIMIT_EXCEEDED', 'AEAD send byte limit exceeded');
        }

        const counter = this.sendCounter;
        const nonce = buildAeadNonce(this.sendDir, counter);
        const key = this.sendKey;

        try {
          const cipherBuf = await crypto.subtle.encrypt(
            {
              name: 'AES-GCM',
              iv: nonce,
              additionalData: this.sendAad,
              tagLength: AEAD_TAG_BYTES * 8,
            },
            key,
            ptCopy,
          );
          if (this.frozen || !this.sendKey) {
            throw new AssistCryptoError('AEAD_FROZEN', 'AEAD channel frozen during seal');
          }
          const cipherBytes = new Uint8Array(cipherBuf);
          const frame = new Uint8Array(new ArrayBuffer(AEAD_NONCE_BYTES + cipherBytes.length));
          frame.set(nonce, 0);
          frame.set(cipherBytes, AEAD_NONCE_BYTES);

          this.sendCounter = counter + 1;
          this.bytesSent += ptCopy.length;
          return frame;
        } catch (err) {
          this.freeze();
          if (err instanceof AssistCryptoError) throw err;
          throw new AssistCryptoError('AEAD_AUTH_FAILED', 'AEAD encryption failed', { cause: err });
        }
      } finally {
        wipeBytes(ptCopy);
      }
    });

    this.sendQueue = task.then(
      () => undefined,
      () => undefined,
    );
    return task;
  }

  /**
   * Serialized AEAD open. Copies frame synchronously before queuing and
   * validates frame bounds, direction, zero nonce bytes, exact sequential
   * counter, and prospective byte cap before calling subtle.decrypt.
   * Any error freezes the channel fail-closed.
   */
  open(frame: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
    if (this.frozen || !this.recvKey) {
      return Promise.reject(new AssistCryptoError('AEAD_FROZEN', 'AEAD channel is frozen'));
    }
    if (frame.length < AEAD_OVERHEAD_BYTES || frame.length > MAX_FRAME_BYTES) {
      this.freeze();
      return Promise.reject(
        new AssistCryptoError(
          'AEAD_FRAME_INVALID',
          `AEAD frame length ${frame.length} outside [${AEAD_OVERHEAD_BYTES}, ${MAX_FRAME_BYTES}]`,
        ),
      );
    }

    const frameCopy = copyBytes(frame);

    const task = this.recvQueue.then(async (): Promise<Uint8Array<ArrayBuffer>> => {
      if (this.frozen || !this.recvKey) {
        throw new AssistCryptoError('AEAD_FROZEN', 'AEAD channel is frozen');
      }

      // Check direction byte
      if (frameCopy[0] !== this.recvDir) {
        this.freeze();
        throw new AssistCryptoError(
          'AEAD_FRAME_INVALID',
          `Unexpected AEAD direction byte ${frameCopy[0]}, expected ${this.recvDir}`,
        );
      }

      // Check reserved trailing nonce bytes [9..11] == 0
      if (frameCopy[9] !== 0 || frameCopy[10] !== 0 || frameCopy[11] !== 0) {
        this.freeze();
        throw new AssistCryptoError('AEAD_FRAME_INVALID', 'Non-zero reserved nonce bytes [9..11]');
      }

      // Check high counter bytes [1..5] == 0 BEFORE any Number conversion
      if (
        frameCopy[1] !== 0 ||
        frameCopy[2] !== 0 ||
        frameCopy[3] !== 0 ||
        frameCopy[4] !== 0 ||
        frameCopy[5] !== 0
      ) {
        this.freeze();
        throw new AssistCryptoError('AEAD_FRAME_INVALID', 'Non-zero high counter bytes [1..5]');
      }

      const counter = (frameCopy[6] << 16) | (frameCopy[7] << 8) | frameCopy[8];
      if (this.recvCounter >= MAX_FRAMES_PER_KEY || counter !== this.recvCounter) {
        this.freeze();
        throw new AssistCryptoError(
          'AEAD_COUNTER_MISMATCH',
          `AEAD counter mismatch: got ${counter}, expected ${this.recvCounter}`,
        );
      }

      const plaintextLen = frameCopy.length - AEAD_OVERHEAD_BYTES;
      if (this.bytesReceived + plaintextLen > MAX_BYTES_PER_KEY) {
        this.freeze();
        throw new AssistCryptoError('AEAD_LIMIT_EXCEEDED', 'AEAD receive byte limit exceeded');
      }

      const nonce = copyBytes(frameCopy.subarray(0, AEAD_NONCE_BYTES));
      const cipherAndTag = copyBytes(frameCopy.subarray(AEAD_NONCE_BYTES));
      const key = this.recvKey;

      try {
        const plainBuf = await crypto.subtle.decrypt(
          {
            name: 'AES-GCM',
            iv: nonce,
            additionalData: this.recvAad,
            tagLength: AEAD_TAG_BYTES * 8,
          },
          key,
          cipherAndTag,
        );
        const plainBytes = new Uint8Array(plainBuf);
        if (this.frozen || !this.recvKey) {
          wipeBytes(plainBytes);
          throw new AssistCryptoError('AEAD_FROZEN', 'AEAD channel frozen during open');
        }
        // Advance counter and byte count ONLY after tag verification succeeds.
        this.recvCounter = counter + 1;
        this.bytesReceived += plaintextLen;
        return plainBytes;
      } catch (err) {
        this.freeze();
        if (err instanceof AssistCryptoError) throw err;
        throw new AssistCryptoError('AEAD_AUTH_FAILED', 'AEAD tag verification failed', { cause: err });
      }
    });

    this.recvQueue = task.then(
      () => undefined,
      () => undefined,
    );
    return task;
  }
}
