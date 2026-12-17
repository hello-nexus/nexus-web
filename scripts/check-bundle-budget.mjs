#!/usr/bin/env node
/**
 * Release bundle size guard for BUILD_TARGET=service (dev tools OFF).
 *
 * Budgets are set to the post-trim measured size plus 3% headroom:
 *   - Startup bundle: index.html + every static script/stylesheet/modulepreload
 *     referenced in index.html + the active English locale chunk (assets/en-*.js).
 *   - Total web size: every shipped file under dist/ (excluding *.map).
 *
 * Runs automatically at the end of `npm run build:service`. Skipped when
 * DEV_TOOLS=1 because local dev-tools builds intentionally include Storybook,
 * simulator UI, and mock data chunks.
 *
 * To raise a budget on purpose:
 *   Update STARTUP_BUDGET_BYTES or TOTAL_BUDGET_BYTES below and note why the
 *   shipped bundle grew in your commit message.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Measured after ra-trim: startup 4,556,498 B (+3% = 4,693,193 B),
// total 15,380,794 B (+3% = 15,842,218 B).
export const STARTUP_BUDGET_BYTES = 4_693_193;
export const TOTAL_BUDGET_BYTES = 15_842_218;

const STATIC_REF_RE = /(?:src|href)="(\/assets\/[^"]+)"/g;

function walkFiles(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      walkFiles(full, out);
    } else if (!entry.endsWith('.map')) {
      out.push({ path: full, size: st.size });
    }
  }
  return out;
}

export function measureServiceDist(distDir) {
  const indexPath = join(distDir, 'index.html');
  const html = readFileSync(indexPath, 'utf8');
  const files = walkFiles(distDir);
  const byRel = new Map(files.map((f) => [relative(distDir, f.path).replace(/\\/g, '/'), f.size]));

  const startupSet = new Set(['index.html']);
  for (const match of html.matchAll(STATIC_REF_RE)) {
    startupSet.add(match[1].replace(/^\//, ''));
  }
  const enLocale = [...byRel.keys()].filter((rel) => /^assets\/en-[^/]+\.js$/.test(rel));
  for (const rel of enLocale) {
    startupSet.add(rel);
  }

  let startupBytes = 0;
  for (const rel of startupSet) {
    const size = byRel.get(rel);
    if (size === undefined) {
      throw new Error(`Startup asset referenced by index.html is missing from dist/: ${rel}`);
    }
    startupBytes += size;
  }

  let totalBytes = 0;
  for (const f of files) {
    totalBytes += f.size;
  }

  const largest = [...byRel.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);

  return { startupBytes, totalBytes, fileCount: files.length, enLocaleCount: enLocale.length, largest };
}

export function checkBundleBudget(
  distDir,
  {
    startupBudget = STARTUP_BUDGET_BYTES,
    totalBudget = TOTAL_BUDGET_BYTES,
  } = {},
) {
  const m = measureServiceDist(distDir);
  const failures = [];

  if (m.startupBytes > startupBudget) {
    failures.push(
      `Startup bundle exceeded budget: ${m.startupBytes.toLocaleString('en-US')} B > ` +
        `${startupBudget.toLocaleString('en-US')} B (+${(m.startupBytes - startupBudget).toLocaleString('en-US')} B).`,
    );
  }
  if (m.totalBytes > totalBudget) {
    failures.push(
      `Total web bundle exceeded budget: ${m.totalBytes.toLocaleString('en-US')} B > ` +
        `${totalBudget.toLocaleString('en-US')} B (+${(m.totalBytes - totalBudget).toLocaleString('en-US')} B).`,
    );
  }

  if (failures.length > 0) {
    const topList = m.largest
      .map(([rel, sz]) => `  - ${rel}: ${sz.toLocaleString('en-US')} B`)
      .join('\n');
    const message = [
      ...failures,
      'Largest shipped files:',
      topList,
      'If this growth is intentional, raise STARTUP_BUDGET_BYTES or TOTAL_BUDGET_BYTES in scripts/check-bundle-budget.mjs and document the reason in your commit.',
    ].join('\n');
    return { ok: false, message, ...m };
  }

  return {
    ok: true,
    message:
      `Bundle budget OK: startup ${m.startupBytes.toLocaleString('en-US')} / ${startupBudget.toLocaleString('en-US')} B, ` +
      `total ${m.totalBytes.toLocaleString('en-US')} / ${totalBudget.toLocaleString('en-US')} B (${m.fileCount} files).`,
    ...m,
  };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  if (process.env.DEV_TOOLS === '1') {
    console.log('Skipping release bundle budget check (DEV_TOOLS=1).');
    process.exit(0);
  }
  const distDir = resolve(fileURLToPath(new URL('../dist', import.meta.url)));
  const result = checkBundleBudget(distDir);
  if (!result.ok) {
    console.error(result.message);
    process.exit(1);
  }
  console.log(result.message);
}
