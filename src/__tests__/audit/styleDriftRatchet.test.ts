// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * Drift ratchet over the advisory style audits. The audits stay advisory for
 * humans (`npm run audit:styles`), but the finding counts must never grow:
 * new code uses the tokens/mixins from day one. When a migration pass lowers
 * a count, ratchet the baseline down to lock in the progress.
 */
const RATCHETS = [
  {
    script: 'audit-styles.mjs',
    pattern: /(\d+) total findings/,
    // The Frames history card's enlarged avg-fps number needs a tighter
    // line-height than text-heading's own 1.3 (the hero digits otherwise
    // carry visible line-box padding); it added a second raw type line.
    // The calendar views (time grid, month grid, agenda, tiles) lay out at the
    // panel design-px scale like the other widgets, so their sizes and radii are raw.
    // The reminders tile and immersive view lay out at the panel design-px scale like the calendar's, so their sizes and radii are raw.
    // The performance overlay preview mocks the native overlay, so its type, radii and plate colors are raw em and rgba values.
    // The resizable calculator's display and key labels are sized in container units, so they scale with the tile.
    baseline: 796,
    hint: 'use the --radius/--shadow/--alpha/--blur/--ease tokens and text mixins instead of raw values (run "npm run audit:styles" for the list)',
  },
  {
    // Blur is fully migrated, so it is pinned at 0 rather than left to hide
    // under the total's slack.
    script: 'audit-styles.mjs',
    args: ['--axis=blur'],
    label: 'audit-styles.mjs --axis=blur',
    pattern: /(\d+) total findings/,
    baseline: 0,
    hint: 'use --blur-backdrop / --blur-chip / --blur-defocus, and never hand-write -webkit-backdrop-filter (lightningcss autoprefixes the unprefixed property; writing the prefix makes it DROP the unprefixed one, which renders nothing on Blink)',
  },
  {
    script: 'audit-text-styles.mjs',
    pattern: /(\d+) raw declarations/,
    // Panel monitoring gauges carry their value/label type inline: the value
    // size rides --type-gauge-value (the em tier per _text.scss), and its
    // line-height / letter-spacing match every existing gauge. New gauge
    // designs add more of that same idiom, so the cap tracks up with them (the
    // Fill gauge added 4).
    // The calendar widget's date/day/month display fonts are the same em-tier
    // idiom (like the clock).
    // The calendar views' event text sits at fixed design-px sizes inside
    // scaled panel tiles, the same idiom as the gauges.
    // The reminders tile and immersive text sits at fixed design-px sizes, the same idiom as the calendar text.
    // The performance overlay preview mocks the native overlay's own type sizes.
    // The resizable calculator's display and key labels are sized in container units, so they scale with the tile.
    baseline: 538,
    hint: 'use the @include text-* mixins or var(--type-*/--weight-*) tokens from _text.scss (run "npm run audit:text-styles" for the list)',
  },
] as const;

const REPO_ROOT = join(__dirname, '..', '..', '..');

function findings(script: string, pattern: RegExp, args: readonly string[] = []): number {
  const out = execFileSync('node', [join(REPO_ROOT, 'scripts', script), ...args], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  // A fully migrated axis prints an "OK" line and no count.
  if (/^OK {2}/m.test(out)) return 0;
  const match = out.match(pattern);
  expect(match, `could not parse findings count from ${script} output`).toBeTruthy();
  return Number(match![1]);
}

describe('style drift ratchet', () => {
  it.each(RATCHETS.map(r => [('label' in r ? r.label : r.script), r] as const))('%s finding count does not grow', (label, ratchet) => {
    const count = findings(ratchet.script, ratchet.pattern, 'args' in ratchet ? ratchet.args : []);
    expect(
      count,
      `${label} findings grew ${ratchet.baseline} -> ${count}; ${ratchet.hint}`,
    ).toBeLessThanOrEqual(ratchet.baseline);
    if (count < ratchet.baseline) {
      console.warn(`${label} findings dropped to ${count}; ratchet the baseline down to lock it in`);
    }
  });
});
