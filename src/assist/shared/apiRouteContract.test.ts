// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { createRepApiClient, type AssistMe } from '../rep/repApi';

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB_ASSIST_DIR = resolve(HERE, '..');
const WORKTREE_ROOT = resolve(HERE, '../../..');

// Authoritative web-facing /assist routes exposed by nexus-api (ra-api-landing).
// Also cross-checked live against sibling nexus-api NestJS controllers when present.
const EXPECTED_API_WEB_ROUTES = new Set<string>([
  // AssistController: the rep page, with the rep's account token
  'GET /assist/me',
  'GET /assist/audit',
  'GET /assist/sessions',
  'GET /assist/sessions/history',
  'GET /assist/sessions/:param/audit',
  'POST /assist/claims',
  'POST /assist/sessions/:param/cancel',
  // AssistConsoleController: the console frame, with its own key
  'POST /assist/sessions/:param/lease/challenge',
  'POST /assist/sessions/:param/lease/renew',
  'POST /assist/sessions/:param/end/console/challenge',
  'POST /assist/sessions/:param/end/console',
]);

const EXPECTED_ASSIST_ME_FIELDS = [
  'accountId',
  'brandId',
  'brandName',
  'seeAllSessions',
];

function normalizeRoutePath(raw: string): string {
  const withoutQuery = raw.split('?')[0];
  return withoutQuery
    .replace(/\$\{[^}]+\}/g, ':param')
    .replace(/:[A-Za-z_][A-Za-z0-9_]*/g, ':param')
    .replace(/\/+/g, '/')
    .replace(/\/$/, '');
}

function walkTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkTsFiles(full));
    } else if (
      /\.(ts|tsx)$/.test(entry.name)
      && !entry.name.includes('.test.')
      && !entry.name.endsWith('.d.ts')
    ) {
      out.push(full);
    }
  }
  return out;
}

function extractWebAssistRouteCalls(): Array<{ route: string; file: string }> {
  const found: Array<{ route: string; file: string }> = [];

  const repApiPath = join(WEB_ASSIST_DIR, 'rep', 'repApi.ts');
  const repApiSrc = readFileSync(repApiPath, 'utf8');
  const repCallRe = /\brequest(?:<[^>]+>)?\(\s*'(GET|POST|PUT|PATCH|DELETE)'\s*,\s*(['`])(\/assist\/[^'`]+)\2/g;
  for (const m of repApiSrc.matchAll(repCallRe)) {
    found.push({
      route: `${m[1]} ${normalizeRoutePath(m[3])}`,
      file: 'src/assist/rep/repApi.ts',
    });
  }
  // listSessionAudit passes safePath built from `/assist/sessions/${...}/audit`.
  const safePathRe = /safePath\s*=\s*[\s\S]*?:\s*`(\/assist\/[^`]+)`/g;
  for (const m of repApiSrc.matchAll(safePathRe)) {
    found.push({
      route: `GET ${normalizeRoutePath(m[1])}`,
      file: 'src/assist/rep/repApi.ts',
    });
  }

  const consoleApiPath = join(WEB_ASSIST_DIR, 'console', 'consoleApi.ts');
  const consoleApiSrc = readFileSync(consoleApiPath, 'utf8');
  const consoleCallRe = /\bpostJson(?:<[^>]+>)?\(\s*(['`])(\/assist\/[^'`]+)\1/g;
  for (const m of consoleApiSrc.matchAll(consoleCallRe)) {
    found.push({
      route: `POST ${normalizeRoutePath(m[2])}`,
      file: 'src/assist/console/consoleApi.ts',
    });
  }

  // Catch any raw '/assist/...' HTTP path string added in any non-test file under src/assist/.
  const anyPathRe = /(['`])(\/assist\/[^'`\s]+)\1/g;
  for (const file of walkTsFiles(WEB_ASSIST_DIR)) {
    const rel = file.slice(WORKTREE_ROOT.length + 1);
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(anyPathRe)) {
      const normalized = normalizeRoutePath(m[2]);
      if (!found.some((entry) => entry.route.endsWith(` ${normalized}`))) {
        found.push({ route: `ANY ${normalized}`, file: rel });
      }
    }
  }

  return found;
}

function findNexusApiAssistDir(): string | null {
  const candidates = [
    resolve(WORKTREE_ROOT, '..', 'nexus-api-ra-phase1', 'src', 'assist'),
    resolve(WORKTREE_ROOT, '..', '..', 'nexus-api', 'src', 'assist'),
    resolve(WORKTREE_ROOT, '..', 'nexus-api', 'src', 'assist'),
  ];
  for (const dir of candidates) {
    if (existsSync(join(dir, 'assist.controller.ts'))) {
      return dir;
    }
  }
  return null;
}

function parseNestControllerRoutes(assistDir: string): Set<string> {
  const routes = new Set<string>();
  const controllerFiles = readdirSync(assistDir).filter((f) => f.endsWith('.controller.ts'));
  for (const file of controllerFiles) {
    // The offer routes are for the PC and the admin routes for the admin portal.
    if (file === 'assist-offer.controller.ts' || file === 'assist-admin.controller.ts') continue;
    const src = readFileSync(join(assistDir, file), 'utf8');
    const ctrlMatch = /@Controller\(\s*'([^']+)'\s*\)/.exec(src);
    if (!ctrlMatch) continue;
    const prefix = ctrlMatch[1].replace(/^\/+|\/+$/g, '');
    const methodRe = /@(Get|Post|Put|Patch|Delete)\(\s*(?:'([^']*)')?\s*\)/g;
    for (const m of src.matchAll(methodRe)) {
      const verb = m[1].toUpperCase();
      const sub = (m[2] ?? '').replace(/^\/+|\/+$/g, '');
      const fullPath = normalizeRoutePath(`/${prefix}${sub ? `/${sub}` : ''}`);
      routes.add(`${verb} ${fullPath}`);
    }
  }
  return routes;
}

function parseInterfaceFields(source: string, interfaceName: string): string[] {
  const match = new RegExp(`export interface ${interfaceName}\\s*\\{([\\s\\S]*?)\\n\\}`).exec(source);
  if (!match) {
    throw new Error(`Could not find export interface ${interfaceName}`);
  }
  const fields: string[] = [];
  for (const line of match[1].split('\n')) {
    const prop = /^\s*([A-Za-z_][A-Za-z0-9_]*)\??:/.exec(line);
    if (prop) fields.push(prop[1]);
  }
  return fields.sort();
}

describe('Remote Assist web-to-API route and /assist/me contract', () => {
  it('every /assist route called by nexus-web exists in nexus-api', () => {
    const calls = extractWebAssistRouteCalls();
    expect(calls.length).toBeGreaterThanOrEqual(10);

    const apiDir = findNexusApiAssistDir();
    const apiRoutes = apiDir ? parseNestControllerRoutes(apiDir) : EXPECTED_API_WEB_ROUTES;

    const missing: string[] = [];
    for (const call of calls) {
      if (call.route.startsWith('ANY ')) {
        const pathOnly = call.route.slice(4);
        const exists = [...apiRoutes].some((r) => r.endsWith(` ${pathOnly}`));
        if (!exists) missing.push(`${call.route} (${call.file})`);
      } else if (!apiRoutes.has(call.route)) {
        missing.push(`${call.route} (${call.file})`);
      }
    }

    expect(missing, `nexus-web calls /assist route(s) missing from nexus-api`).toEqual([]);

    if (apiDir) {
      // Keep the checked-in route set synchronized with live nexus-api controllers.
      expect([...apiRoutes].sort()).toEqual([...EXPECTED_API_WEB_ROUTES].sort());
    }
  });

  it('AssistMe fields match what nexus-api answers and survive getMe()', async () => {
    const repApiSrc = readFileSync(join(WEB_ASSIST_DIR, 'rep', 'repApi.ts'), 'utf8');
    const webFields = parseInterfaceFields(repApiSrc, 'AssistMe');
    expect(webFields).toEqual(EXPECTED_ASSIST_ME_FIELDS);

    const apiDir = findNexusApiAssistDir();
    if (apiDir) {
      const controllerSrc = readFileSync(join(apiDir, 'assist.controller.ts'), 'utf8');
      const answer = /@Get\('me'\)[\s\S]*?return \{([^}]*)\}/.exec(controllerSrc);
      expect(answer?.[1].split(',').map((f) => f.trim()).filter(Boolean).sort()).toEqual(webFields);
    }

    const mePayload: AssistMe = {
      accountId: '550e8400-e29b-41d4-a716-446655440001',
      brandId: 'ibuypower',
      brandName: 'iBUYPOWER',
      seeAllSessions: false,
    };
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify(mePayload), { status: 200 }));
    const api = createRepApiClient({
      baseUrl: 'https://api.hellonexus.com',
      fetchImpl: fetchMock,
      getToken: async () => 'jwt-token',
    });

    const res = await api.getMe();
    expect(res).toEqual(mePayload);
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.hellonexus.com/assist/me');
    expect(fetchMock.mock.calls[0][1]?.credentials).toBe('omit');
  });
});
