// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-expect-error ESM script without declaration file
import { checkBundleBudget, measureServiceDist } from '../../scripts/check-bundle-budget.mjs';

function makeTempDist(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'nexus-budget-'));
  for (const [rel, content] of Object.entries(files)) {
    const full = join(dir, rel);
    mkdirSync(join(full, '..'), { recursive: true });
    writeFileSync(full, content, 'utf8');
  }
  return dir;
}

describe('check-bundle-budget', () => {
  it('passes when startup and total sizes are within budget', () => {
    const dir = makeTempDist({
      'index.html': '<script src="/assets/index-abc.js"></script><link rel="stylesheet" href="/assets/index-abc.css">',
      'assets/index-abc.js': 'x'.repeat(100),
      'assets/index-abc.css': 'y'.repeat(50),
      'assets/en-123.js': 'z'.repeat(80),
      'assets/lazy-456.js': 'w'.repeat(200),
      'assets/index-abc.js.map': 'm'.repeat(9999),
    });
    try {
      const m = measureServiceDist(dir);
      expect(m.startupBytes).toBe(
        '<script src="/assets/index-abc.js"></script><link rel="stylesheet" href="/assets/index-abc.css">'.length + 100 + 50 + 80,
      );
      expect(m.totalBytes).toBe(m.startupBytes + 200);

      const res = checkBundleBudget(dir, { startupBudget: m.startupBytes, totalBudget: m.totalBytes });
      expect(res.ok).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('fails with instructions on how to raise the budget when startup or total grows past the limit', () => {
    const dir = makeTempDist({
      'index.html': '<script src="/assets/index-abc.js"></script>',
      'assets/index-abc.js': 'x'.repeat(500),
      'assets/en-123.js': 'z'.repeat(200),
      'assets/other-456.js': 'w'.repeat(1000),
    });
    try {
      const res = checkBundleBudget(dir, { startupBudget: 400, totalBudget: 1000 });
      expect(res.ok).toBe(false);
      expect(res.message).toContain('Startup bundle exceeded budget');
      expect(res.message).toContain('Total web bundle exceeded budget');
      expect(res.message).toContain('scripts/check-bundle-budget.mjs');
      expect(res.message).toContain('STARTUP_BUDGET_BYTES');
      expect(res.message).toContain('TOTAL_BUDGET_BYTES');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
