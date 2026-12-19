// What the rep's live view needs from the sealed session: opaque cb frames in
// both directions, a signal when the session resumed after an interruption,
// and a way to end it. The session itself lives in console/supportSession.ts.

export interface CobrowseTransport {
  readonly sessionId: string;
  readonly brandId: string;
  readonly brandName: string;
  sendFrame(bytes: Uint8Array): Promise<void>;
  onFrame(listener: (bytes: Uint8Array<ArrayBuffer>) => void): () => void;
  /** Fires when the live leg is attached again after a freeze; frames in between were lost. */
  onResume(listener: () => void): () => void;
  /** Fires when the live leg is lost and the session is trying to resume; input sent now would be dropped. */
  onSuspend(listener: () => void): () => void;
  endSession(reason?: 'rep_end' | 'console_error'): Promise<void>;
  /** Seconds since the customer allowed the session and seconds left before its signed limit; null before that. */
  clock(): SessionClock | null;
}

export interface SessionClock {
  readonly elapsedSeconds: number;
  readonly remainingSeconds: number;
}
