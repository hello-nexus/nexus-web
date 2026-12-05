// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_REGISTRY } from '../panel/widgets/registry';
import { builtinNameKeys, builtinNamesJson } from '../../scripts/gen-builtin-widget-names.mjs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('built-in widget names the service embeds', () => {
  it('the checked-in copies are what the generator writes', () => {
    const generated = builtinNamesJson();
    expect(read('./builtinWidgetNames.json')).toBe(generated);
    expect(read('../../sdk/docs/wingman/builtin-widget-names.json')).toBe(generated);
  });

  it('the generator finds the name key of every built-in app', () => {
    const found = new Set<string>(builtinNameKeys());
    const missing = Object.entries(APP_REGISTRY).filter(([, app]) => !found.has(app.meta.i18nKey)).map(([type]) => type);
    expect(missing).toEqual([]);
  });
});
