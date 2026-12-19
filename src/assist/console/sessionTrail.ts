// What happened to one rep session, kept in memory so the session-ended screen can show why it ended.

const MAX_ENTRIES = 200;

export interface SessionTrailEntry {
  /** Wall clock, ms since the epoch. */
  readonly at: number;
  readonly event: string;
  readonly detail?: string;
}

export class SessionTrail {
  private readonly entries: SessionTrailEntry[] = [];
  private dropped = 0;
  private readonly now: () => number;

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  record(event: string, detail?: string): void {
    if (this.entries.length >= MAX_ENTRIES) {
      this.entries.shift();
      this.dropped += 1;
    }
    this.entries.push(detail ? { at: this.now(), event, detail } : { at: this.now(), event });
  }

  list(): readonly SessionTrailEntry[] {
    return this.entries;
  }

  /** One line per entry in UTC, oldest first. */
  format(header: readonly string[] = []): string {
    const lines = [...header];
    if (this.dropped > 0) lines.push(`(${this.dropped} earlier entries dropped)`);
    for (const e of this.entries) {
      const at = new Date(e.at).toISOString().slice(11, 23);
      lines.push(`${at} UTC ${e.event}${e.detail ? ` ${e.detail}` : ''}`);
    }
    return lines.join('\n');
  }
}
