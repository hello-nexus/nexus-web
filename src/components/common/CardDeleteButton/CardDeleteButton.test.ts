// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(__dirname, 'CardDeleteButton.module.scss'), 'utf8');

describe('CardDeleteButton hover reveal on touch and hover-less surfaces', () => {
  it('reveals hover buttons at rest for both (hover: none) and (pointer: coarse)', () => {
    expect(css).toMatch(/@media\s*\(hover:\s*none\)\s*,\s*\(pointer:\s*coarse\)\s*\{[^}]*\.root\[data-card-delete='hover'\]\s*\{[^}]*opacity:\s*1;[^}]*pointer-events:\s*auto;/s);
  });
});
