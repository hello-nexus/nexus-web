// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { FileAssembler, FILE_IDLE_MS, FILE_MAX_BYTES, safeFileName } from './fileAssembler';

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

describe('FileAssembler file types', () => {
  const named = (name: string) => new FileAssembler().push({ ...chunk('f', 0, [1, 2, 3, 4, 5, 6]), name });

  it.each([
    'nexus-support-2026.zip', 'nexus-diagnostics-2026.pdf', 'Y70-20261217-101500.png',
    'Streaming.nexus-deck', 'Ocean.nexus-preset', 'Keyboard.nexusmap', 'Default.nexusprofile', 'REPORT.ZIP',
  ])('takes the Nexus export %s', (name) => {
    expect(named(name)?.name).toBe(name);
  });

  it.each([
    'Game 2026-12-17 10-15 Nexus report.html', 'setup.exe', 'run.bat', 'macro.docm', 'shortcut.lnk', 'script.js', 'page.hta', 'logs.zip.exe', 'logs.zip.', 'zip', '.zip', 'download', '',
  ])('refuses the type of "%s"', (name) => {
    expect(named(name)).toBeNull();
  });

  it('keeps the type when it shortens a long name', () => {
    const name = named(`${'a'.repeat(300)}.nexusprofile`)?.name;
    expect(name).toHaveLength(120);
    expect(name).toMatch(/a\.nexusprofile$/);
  });
});

describe('FileAssembler limits', () => {
  it('holds one file at a time and drops a second one that starts meanwhile', () => {
    const a = new FileAssembler();
    a.push(chunk('f', 0, [1, 2, 3]));
    expect(a.push(chunk('g', 0, [1, 2, 3, 4, 5, 6]))).toBeNull();
    expect(a.isOpen('f')).toBe(true);
    expect(a.isOpen('g')).toBe(false);
  });

  it('caps a file at 64 MB', () => {
    expect(FILE_MAX_BYTES).toBe(64 * 1024 * 1024);
  });

  it('forgets a partial file after the idle timeout so the next one can start', () => {
    const a = new FileAssembler();
    a.push(chunk('f', 0, [1, 2, 3]), 1000);
    expect(a.push(chunk('g', 0, [1, 2, 3, 4, 5, 6]), 1000 + FILE_IDLE_MS + 1)).not.toBeNull();
    expect(a.isOpen('f')).toBe(false);
  });
});

describe('safeFileName', () => {
  it('strips separators, leading dots and control characters', () => {
    expect(safeFileName('../..\\evil/name?.zip')).toBe('_.._evil_name_.zip');
    expect(safeFileName('...')).toBe('download');
    expect(safeFileName('a\u0000b')).toBe('a_b');
  });
});
