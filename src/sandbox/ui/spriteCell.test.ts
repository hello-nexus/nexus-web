import { describe, it, expect } from 'vitest';
import { cellSource } from './spriteCell';

describe('cellSource', () => {
  it('maps a frame to its column and row', () => {
    expect(cellSource(384, 12, 32, 32, 14)).toEqual({ sx: 64, sy: 32, sw: 32, sh: 32 });
  });

  it('wraps a frame past the end of a row onto the next', () => {
    expect(cellSource(192, 12, 16, 16, 12)).toEqual({ sx: 0, sy: 16, sw: 16, sh: 16 });
  });

  it('reads the same source cell at any zoom', () => {
    expect(cellSource(192, 12, 48, 48, 14)).toEqual(cellSource(192, 12, 16, 16, 14));
  });

  it('keeps a non-square cell box in source units', () => {
    expect(cellSource(480, 10, 96, 40, 3)).toEqual({ sx: 144, sy: 0, sw: 48, sh: 20 });
  });
});
