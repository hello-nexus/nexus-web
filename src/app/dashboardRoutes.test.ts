import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { urlSegmentForView } from '../hooks/useRoute';
import routes from './dashboardRoutes.json';

// nexus-service's route-collision test reads this file to fail an API GET on a page path.
const REPO_ROOT = resolve(__dirname, '../..');

describe('dashboardRoutes.json', () => {
  it('lists the URL segment of every view the dashboard renders', () => {
    const source = readFileSync(resolve(REPO_ROOT, 'src/app/Dashboard.tsx'), 'utf8');
    const views = [...source.matchAll(/^\s+case '([a-z-]+)':/gm)].map(m => m[1]).filter(v => v !== 'system');
    expect(views.length).toBeGreaterThan(10);
    const owned = new Set([...routes.system, ...routes.topLevel]);
    expect(views.map(urlSegmentForView).filter(segment => !owned.has(segment))).toEqual([]);
  });
});
