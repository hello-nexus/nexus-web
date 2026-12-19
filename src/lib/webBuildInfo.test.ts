import { describe, expect, it } from 'vitest';
import { buildInfoJson, parseWebCommit, resolveWebCommit } from '../../scripts/web-build-info';

const SHA = 'fab446110a1b2c3d4e5f60718293a4b5c6d7e8f9';

describe('web build info', () => {
  it('writes the commit as the one webCommit field', () => {
    expect(JSON.parse(buildInfoJson(SHA))).toEqual({ webCommit: SHA });
  });

  it('accepts a git output line and normalizes case', () => {
    expect(parseWebCommit(` ${SHA.toUpperCase()}\n`)).toBe(SHA);
  });

  it('rejects the placeholder, short, long and non-hex values', () => {
    for (const bad of ['0'.repeat(40), SHA.slice(1), SHA + 'a', 'g'.repeat(40), '', undefined]) {
      expect(parseWebCommit(bad)).toBeNull();
    }
    expect(() => buildInfoJson('0'.repeat(40))).toThrow();
  });

  describe('resolveWebCommit', () => {
    const OTHER = 'a'.repeat(40);
    const gitFor = (top: string | null, head: string | null) => (args: string[]) => (args[1] === '--show-toplevel' ? top : head);
    const same = (a: string, b: string) => a === b;

    it('prefers the environment commit', () => {
      expect(resolveWebCommit({ env: OTHER, git: gitFor('/w', SHA), samePath: same, dir: '/w' })).toBe(OTHER);
    });

    it('uses HEAD when the directory is its own repository top level', () => {
      expect(resolveWebCommit({ env: undefined, git: gitFor('/w\n', SHA + '\n'), samePath: same, dir: '/w' })).toBe(SHA);
    });

    it('refuses an enclosing repository, no repository, or a bad HEAD, without throwing', () => {
      expect(resolveWebCommit({ env: undefined, git: gitFor('/outer', SHA), samePath: same, dir: '/outer/web' })).toBeNull();
      expect(resolveWebCommit({ env: undefined, git: gitFor(null, null), samePath: same, dir: '/w' })).toBeNull();
      expect(resolveWebCommit({ env: undefined, git: gitFor('/w', 'nope'), samePath: same, dir: '/w' })).toBeNull();
    });
  });
});
