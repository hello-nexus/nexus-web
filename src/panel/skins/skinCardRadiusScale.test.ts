// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// Every skin card radius must follow the Widget padding setting through --panel-radius-factor; a plain zero stays square by design.
describe('skin card radius follows the padding setting', () => {
  const dir = __dirname;
  const files = readdirSync(dir).filter(f => f.endsWith('.scss') && f !== 'skinBase.scss');
  const decl = /--(?:skin|panel)-card-radius:\s*([^;]+);/g;

  it.each(files)('%s', file => {
    const scss = readFileSync(join(dir, file), 'utf8');
    for (const [, value] of scss.matchAll(decl)) {
      const v = value.trim();
      if (v === '0' || v === '0px' || v.startsWith('#{')) continue;
      expect(v, `${file}: ${v}`).toContain('--panel-radius-factor');
    }
  });

  it('the shared kit mixin scales a non-zero card radius', () => {
    const kit = readFileSync(join(dir, '_kit.scss'), 'utf8');
    expect(kit).toContain('calc(#{$card} * var(--panel-radius-factor, 1))');
  });
});
