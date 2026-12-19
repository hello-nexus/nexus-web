// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { copyFileSync, mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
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

  it('counts relative and base-prefixed asset refs', () => {
    const html = '<script src="./assets/a.js"></script><link href="/app/assets/b.css">';
    const dir = makeTempDist({
      'index.html': html,
      'assets/a.js': 'x'.repeat(10),
      'assets/b.css': 'y'.repeat(20),
      'assets/en-1.js': 'z'.repeat(30),
    });
    try {
      expect(measureServiceDist(dir).startupBytes).toBe(html.length + 10 + 20 + 30);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('throws when the startup set looks wrong', () => {
    const noLocale = makeTempDist({
      'index.html': '<script src="/assets/a.js"></script>',
      'assets/a.js': 'x',
    });
    const noRefs = makeTempDist({
      'index.html': '<p>empty</p>',
      'assets/en-1.js': 'z',
    });
    try {
      expect(() => measureServiceDist(noLocale)).toThrow(/English locale chunk/);
      expect(() => measureServiceDist(noRefs)).toThrow(/references no assets/);
    } finally {
      rmSync(noLocale, { recursive: true, force: true });
      rmSync(noRefs, { recursive: true, force: true });
    }
  });

  it('runs the check when invoked through a symlink', () => {
    const root = mkdtempSync(join(tmpdir(), 'nexus-budget-link-'));
    try {
      mkdirSync(join(root, 'scripts'));
      mkdirSync(join(root, 'dist'));
      const real = join(root, 'scripts', 'check-bundle-budget.mjs');
      copyFileSync(resolve(__dirname, '../../scripts/check-bundle-budget.mjs'), real);
      writeFileSync(join(root, 'dist', 'index.html'), '<p>no assets</p>');
      const link = join(root, 'link.mjs');
      symlinkSync(real, link);
      const env = { ...process.env };
      delete env.DEV_TOOLS;
      const res = spawnSync(process.execPath, [link], { env, encoding: 'utf8' });
      expect(res.status).toBe(1);
      expect(res.stderr).toContain('references no assets');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
