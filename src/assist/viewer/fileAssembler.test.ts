// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { FileAssembler, FILE_MAX_BYTES, safeFileName } from './fileAssembler';

const chunk = (id: string, offset: number, bytes: number[], size = 6) => ({
  id,
  name: 'report.zip',
  size,
  offset,
  bytes: Uint8Array.from(bytes),
});

describe('FileAssembler', () => {
  it('returns the file once every byte arrived, in order', async () => {
    const a = new FileAssembler();
    expect(a.push(chunk('f', 0, [1, 2, 3]))).toBeNull();
    const done = a.push(chunk('f', 3, [4, 5, 6]));
    expect(done?.name).toBe('report.zip');
    expect(new Uint8Array(await done!.blob.arrayBuffer())).toEqual(Uint8Array.from([1, 2, 3, 4, 5, 6]));
  });

  it('drops a transfer whose chunk is out of order or overruns the size', () => {
    const a = new FileAssembler();
    a.push(chunk('f', 0, [1, 2]));
    expect(a.push(chunk('f', 3, [4]))).toBeNull();
    expect(a.push(chunk('f', 2, [3, 4, 5, 6]))).toBeNull();
  });

  it('refuses a transfer that does not start at zero or is too large', () => {
    const a = new FileAssembler();
    expect(a.push(chunk('g', 2, [1]))).toBeNull();
    expect(a.push(chunk('h', 0, [1], FILE_MAX_BYTES + 1))).toBeNull();
  });
});

describe('safeFileName', () => {
  it('strips separators, leading dots and control characters', () => {
    expect(safeFileName('../..\\evil/name?.zip')).toBe('_.._evil_name_.zip');
    expect(safeFileName('...')).toBe('download');
    expect(safeFileName('a\u0000b')).toBe('a_b');
  });
});
