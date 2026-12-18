// Tracks the snapshot/mutation sequence so a lost batch is noticed instead of
// silently replayed onto a diverged document.

export type MutVerdict = 'apply' | 'stale' | 'gap' | 'waiting';

export class Sequencer {
  private last = -1;
  private waiting = true;

  /** Every snapshot is accepted: a new host document restarts the counter. */
  onSnap(seq: number): void {
    this.last = seq;
    this.waiting = false;
  }

  onMut(seq: number): MutVerdict {
    if (this.waiting) return 'waiting';
    if (seq <= this.last) return 'stale';
    if (seq !== this.last + 1) {
      this.waiting = true;
      return 'gap';
    }
    this.last = seq;
    return 'apply';
  }

  /** The stream is not trustworthy until the next snapshot (after a resume or an apply failure). */
  invalidate(): void {
    this.waiting = true;
  }

  get awaitingSnapshot(): boolean {
    return this.waiting;
  }

  get lastSeq(): number {
    return Math.max(0, this.last);
  }
}
