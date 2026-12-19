// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { Sequencer } from './sequencer';

describe('Sequencer', () => {
  it('ignores mutations until a snapshot arrives', () => {
    const s = new Sequencer();
    expect(s.awaitingSnapshot).toBe(true);
    expect(s.onMut(1)).toBe('waiting');
  });

  it('applies consecutive batches and drops duplicates', () => {
    const s = new Sequencer();
    s.onSnap(4);
    expect(s.onMut(5)).toBe('apply');
    expect(s.onMut(5)).toBe('stale');
    expect(s.onMut(6)).toBe('apply');
    expect(s.lastSeq).toBe(6);
  });

  it('reports a gap once, then waits for the next snapshot', () => {
    const s = new Sequencer();
    s.onSnap(1);
    expect(s.onMut(3)).toBe('gap');
    expect(s.onMut(4)).toBe('waiting');
    s.onSnap(10);
    expect(s.onMut(11)).toBe('apply');
  });

  it('accepts a snapshot whose counter restarted', () => {
    const s = new Sequencer();
    s.onSnap(50);
    s.onSnap(1);
    expect(s.onMut(2)).toBe('apply');
  });

  it('invalidate waits for a snapshot', () => {
    const s = new Sequencer();
    s.onSnap(1);
    s.invalidate();
    expect(s.onMut(2)).toBe('waiting');
  });
});
