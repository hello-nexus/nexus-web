import { describe, expect, it } from 'vitest';
import { buildInfoJson, parseWebCommit } from '../../scripts/web-build-info';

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
});
