import { describe, it, expect } from 'vitest';
import catalog from '../../../sdk/docs/catalog.json';
import { checkElement, formatIssue, indexCatalog, type Catalog } from '../propContract';

const ix = indexCatalog(catalog as unknown as Catalog);
const el = (element: string, properties: Record<string, unknown> = {}, attributes: Record<string, string> = {}) => ({ element, properties, attributes });
const codes = (e: ReturnType<typeof el>) => checkElement(ix, e).map((i) => i.code);

describe('propContract', () => {
  it('reports both the unknown value and the missing key when a Tabs entry carries value', () => {
    const issues = checkElement(ix, el('ui-tabs', { tabs: [{ value: 'cpu', label: 'CPU' }] }));
    expect(issues.map((i) => i.code).sort()).toEqual(['missing-field', 'unknown-field']);
    expect(formatIssue(issues.find((i) => i.code === 'missing-field')!)).toBe('Tabs tabs entry is missing the required field `key` [missing-field]. Fix: add `key`');
  });

  it('suggests the near prop for an unknown attribute', () => {
    const [issue] = checkElement(ix, el('ui-text', { value: 'x' }, { sizee: '14' }));
    expect(issue.code).toBe('unknown-prop');
    expect(issue.fix).toContain('did you mean `size`?');
  });

  it('accepts a well formed element and values still loading', () => {
    expect(codes(el('ui-tabs', { tabs: [{ key: 'a', label: 'A' }], value: 'a' }))).toEqual([]);
    expect(codes(el('ui-gauge', { value: undefined }))).toEqual([]);
    expect(codes(el('ui-gauge', { value: null }))).toEqual([]);
    expect(codes(el('ui-gauge', { value: Number.NaN }))).toEqual([]);
  });

  it('flags a raw DOM tag with the SDK component to use and ignores remote plumbing tags', () => {
    expect(checkElement(ix, el('div'))[0].fix).toBe('use `Stack`');
    expect(codes(el('remote-fragment'))).toEqual([]);
    expect(codes(el('ui-not-a-component'))).toEqual([]);
  });

  it('does not treat an object holding a spread-supplied field as missing when the key is present', () => {
    expect(codes(el('ui-tabs', { tabs: [{ key: undefined, label: 'A' }] }))).toEqual([]);
  });
});
