import { describe, expect, it } from 'vitest';
import { withSettingDefaults } from './settingsBridge';

describe('withSettingDefaults', () => {
  it('fills declared defaults and lets stored values win', () => {
    const entries = [{ key: 'zone', default: 'UTC' }, { key: 'hours', default: 24 }, { key: 'none' }];
    expect(withSettingDefaults(entries, { hours: 12 })).toEqual({ zone: 'UTC', hours: 12 });
  });

  it('keeps a stored key the manifest does not declare, and returns the values untouched with no entries', () => {
    const values = { extra: 1 };
    expect(withSettingDefaults([{ key: 'a', default: 1 }], values)).toEqual({ a: 1, extra: 1 });
    expect(withSettingDefaults(undefined, values)).toBe(values);
  });
});
