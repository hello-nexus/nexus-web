// @vitest-environment node
import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'fs';
import { createServer, request as httpRequest, type Server } from 'http';
import { tmpdir } from 'os';
import { join, relative, resolve } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../server.js';

const ROOT_DIR = resolve(__dirname, '../../..');
const SRC_DIR = resolve(ROOT_DIR, 'src');
const ASSIST_DIR = resolve(SRC_DIR, 'assist');
const DIST_DIR = resolve(ROOT_DIR, 'dist');

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...walkFiles(full));
    } else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

describe('Remote Assist build/import isolation (Untested rule #1)', () => {
  it('src/assist/ never imports relayHttp, relayChannel, or relayCrypto', () => {
    const assistFiles = walkFiles(ASSIST_DIR);
    expect(assistFiles.length).toBeGreaterThan(0);
    for (const file of assistFiles) {
      if (file.endsWith('.test.ts') || file.endsWith('.test.tsx')) continue;
      const content = readFileSync(file, 'utf8');
      expect(content, `${relative(ROOT_DIR, file)} must not import relayHttp`).not.toMatch(
        /from\s+['"][^'"]*relayHttp/,
      );
      expect(content, `${relative(ROOT_DIR, file)} must not import relayChannel`).not.toMatch(
        /from\s+['"][^'"]*relayChannel/,
      );
      expect(content, `${relative(ROOT_DIR, file)} must not import relayCrypto`).not.toMatch(
        /from\s+['"][^'"]*relayCrypto/,
      );
    }
  });

  it('no file outside src/assist/ imports from src/assist/, except the dependency-free cb codec', () => {
    const allSrc = walkFiles(SRC_DIR);
    for (const file of allSrc) {
      if (file.startsWith(ASSIST_DIR)) continue;
      const content = readFileSync(file, 'utf8');
      for (const match of content.matchAll(/from\s+['"]([^'"]*\/assist(?:\/[^'"]*)?)['"]/g)) {
        expect(match[1], `${relative(ROOT_DIR, file)} must not import src/assist`).toMatch(
          /\/assist\/shared\/cobrowseCodec$/,
        );
      }
    }
  });

  it('the cb codec the customer app shares has no imports of its own', () => {
    const codec = readFileSync(resolve(ASSIST_DIR, 'shared', 'cobrowseCodec.ts'), 'utf8');
    expect(codec).not.toMatch(/^\s*(?:import|export)\s[^;]*\sfrom\s/m);
    expect(codec).not.toMatch(/\bimport\s*\(/);
  });

  it('vite.config.ts excludes assistRep, assistConsole, and assistSriAndManifestPlugin when BUILD_TARGET=service', () => {
    const viteCfg = readFileSync(resolve(ROOT_DIR, 'vite.config.ts'), 'utf8');
    expect(viteCfg).toMatch(/isServiceBuild\s*\?\s*resolve\(__dirname,\s*'index\.html'\)/);
    expect(viteCfg).toMatch(/!isServiceBuild\s*\?\s*\[assistSriAndManifestPlugin\(\)\]\s*:\s*\[\]/);
  });
});

describe('server.js host isolation, full assist security headers, M2 exact connect-src, and non-assist preservation (H3 & M2)', () => {
  let tmpDist: string;
  let server: Server;
  let serverPort: number;

  beforeAll(async () => {
    tmpDist = mkdtempSync(join(tmpdir(), 'nexus-web-server-test-'));
    mkdirSync(join(tmpDist, 'src', 'assist', 'rep'), { recursive: true });
    mkdirSync(join(tmpDist, 'src', 'assist', 'console'), { recursive: true });
    mkdirSync(join(tmpDist, 'site'), { recursive: true });
    mkdirSync(join(tmpDist, 'assets'), { recursive: true });
    mkdirSync(join(tmpDist, '.well-known'), { recursive: true });

    writeFileSync(join(tmpDist, 'index.html'), '<html><body>MAIN_SPA</body></html>');
    writeFileSync(join(tmpDist, 'site', 'index.html'), '<html><body>MARKETING_SITE</body></html>');
    writeFileSync(join(tmpDist, 'sandbox.html'), '<html><body>SANDBOX_HTML</body></html>');
    writeFileSync(join(tmpDist, 'sw.js'), '// service worker');
    writeFileSync(join(tmpDist, '.well-known', 'assetlinks.json'), '[]');
    writeFileSync(
      join(tmpDist, 'src', 'assist', 'rep', 'index.html'),
      '<html><body>ASSIST_REP<script type="module" src="/assets/rep-123.js"></script></body></html>',
    );
    writeFileSync(
      join(tmpDist, 'src', 'assist', 'console', 'index.html'),
      '<html><body>ASSIST_CONSOLE<script type="module" src="/assets/console-456.js"></script></body></html>',
    );
    writeFileSync(join(tmpDist, 'assets', 'rep-123.js'), 'console.log("rep");');
    writeFileSync(join(tmpDist, 'assets', 'console-456.js'), 'console.log("console");');
    writeFileSync(join(tmpDist, 'assets', 'app-789.js'), 'console.log("dashboard");');
    writeFileSync(
      join(tmpDist, 'assist-asset-manifest.json'),
      JSON.stringify({
        rep: ['/assets/rep-123.js'],
        console: ['/assets/console-456.js'],
        apiOrigin: 'https://api.hellonexus.com',
        directoryOrigin: 'https://static.hellonexus.com',
        relayOrigins: ['wss://relay.hellonexus.com'],
      }),
    );

    const app = createApp({ distDir: tmpDist });
    server = createServer(app);
    await new Promise<void>((resolveListen) => {
      server.listen(0, '127.0.0.1', () => resolveListen());
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind test server');
    serverPort = addr.port;
  });

  afterAll(async () => {
    await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
    rmSync(tmpDist, { recursive: true, force: true });
  });

  async function reqHost(host: string, path: string, method = 'GET') {
    return new Promise<{ status: number; headers: Headers; text: string }>((resolveReq, rejectReq) => {
      const req = httpRequest(
        {
          hostname: '127.0.0.1',
          port: serverPort,
          path,
          method,
          headers: { Host: host },
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => {
            const headers = new Headers();
            for (const [k, v] of Object.entries(res.headers)) {
              if (Array.isArray(v)) headers.set(k, v.join(', '));
              else if (typeof v === 'string') headers.set(k, v);
            }
            resolveReq({
              status: res.statusCode ?? 0,
              headers,
              text: Buffer.concat(chunks).toString('utf8'),
            });
          });
        },
      );
      req.on('error', rejectReq);
      req.end();
    });
  }

  function expectFullAssistHeaders(
    headers: Headers,
    expectedCspPart: string,
    side: 'rep' | 'console' = 'rep',
  ) {
    expect(headers.get('cross-origin-opener-policy')).toBe('same-origin');
    expect(headers.get('x-content-type-options')).toBe('nosniff');
    expect(headers.get('referrer-policy')).toBe('no-referrer');
    expect(headers.get('cache-control')).toBe('no-store');
    const csp = headers.get('content-security-policy') ?? '';
    if (side === 'rep') {
      // The rep page is never framed; it frames only the console origin.
      expect(headers.get('x-frame-options')).toBe('DENY');
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).toContain('frame-src https://console.assist.hellonexus.com;');
    } else {
      // The console may be framed by exactly the rep origin and nothing else.
      expect(headers.get('x-frame-options')).toBeNull();
      expect(csp).toContain('frame-ancestors https://assist.hellonexus.com;');
      expect(csp).not.toContain('frame-src');
    }
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).not.toContain('wasm-unsafe-eval');
    expect(csp).toContain(expectedCspPart);
  }

  it('serves only rep built files on assist.hellonexus.com and returns 404 with full assist headers for everything else', async () => {
    const root = await reqHost('assist.hellonexus.com', '/');
    expect(root.status).toBe(200);
    expect(root.text).toContain('ASSIST_REP');
    expectFullAssistHeaders(root.headers, "connect-src 'self' https://api.hellonexus.com;");

    const repAsset = await reqHost('assist.hellonexus.com', '/assets/rep-123.js');
    expect(repAsset.status).toBe(200);
    expect(repAsset.text).toContain('rep');
    expectFullAssistHeaders(repAsset.headers, "connect-src 'self' https://api.hellonexus.com;");

    const blockedPaths = [
      '/sandbox.html',
      '/index.html',
      '/site/index.html',
      '/src/assist/rep/index.html',
      '/src/assist/console/index.html',
      '/sw.js',
      '/download',
      '/login',
      '/.well-known/assetlinks.json',
      '/assets/console-456.js',
      '/assets/app-789.js',
      '/nonexistent',
    ];
    for (const p of blockedPaths) {
      const r = await reqHost('assist.hellonexus.com', p);
      expect(r.status, `assist.hellonexus.com${p} must be 404`).toBe(404);
      expectFullAssistHeaders(r.headers, "connect-src 'self' https://api.hellonexus.com;");
    }

    const postRes = await reqHost('assist.hellonexus.com', '/', 'POST');
    expect(postRes.status).toBe(405);
    expectFullAssistHeaders(postRes.headers, "connect-src 'self' https://api.hellonexus.com;");
  });

  it('serves only console built files on console.assist.hellonexus.com with exact connect-src (no wildcard wss:)', async () => {
    const root = await reqHost('console.assist.hellonexus.com', '/');
    expect(root.status).toBe(200);
    expect(root.text).toContain('ASSIST_CONSOLE');
    const csp = root.headers.get('content-security-policy') ?? '';
    expect(csp).not.toMatch(/\bwss:[\s;]/);
    expectFullAssistHeaders(
      root.headers,
      "connect-src 'self' https://api.hellonexus.com https://static.hellonexus.com wss://relay.hellonexus.com;",
      'console',
    );

    const consoleAsset = await reqHost('console.assist.hellonexus.com', '/assets/console-456.js');
    expect(consoleAsset.status).toBe(200);
    expectFullAssistHeaders(consoleAsset.headers, 'wss://relay.hellonexus.com', 'console');

    for (const p of ['/sandbox.html', '/src/assist/console/index.html', '/assets/rep-123.js', '/assets/app-789.js']) {
      const r = await reqHost('console.assist.hellonexus.com', p);
      expect(r.status, `console.assist.hellonexus.com${p} must be 404`).toBe(404);
      expectFullAssistHeaders(r.headers, 'wss://relay.hellonexus.com', 'console');
    }
  });

  it('preserves existing non-assist serving on my.localhost and hellonexus.com unchanged', async () => {
    const myRoot = await reqHost('my.localhost', '/');
    expect(myRoot.status).toBe(200);
    expect(myRoot.text).toContain('MAIN_SPA');

    const marketingRoot = await reqHost('hellonexus.com', '/');
    expect(marketingRoot.status).toBe(200);
    expect(marketingRoot.text).toContain('MARKETING_SITE');

    const sandbox = await reqHost('my.localhost', '/sandbox.html');
    expect(sandbox.status).toBe(200);
    expect(sandbox.text).toContain('SANDBOX_HTML');
    expect(sandbox.headers.get('content-security-policy')).toContain('sandbox allow-scripts');

    const download = await reqHost('hellonexus.com', '/download');
    expect(download.status).toBe(200);
    expect(download.text).toContain('MARKETING_SITE');

    const login = await reqHost('hellonexus.com', '/login?next=/foo');
    expect(login.status).toBe(302);
    expect(login.headers.get('location')).toBe('https://build.hellonexus.com/login?next=/foo');

    const deepLink = await reqHost('my.localhost', '/my-computer/devices');
    expect(deepLink.status).toBe(200);
    expect(deepLink.text).toContain('MAIN_SPA');

    const appAsset = await reqHost('my.localhost', '/assets/app-789.js');
    expect(appAsset.status).toBe(200);
    expect(appAsset.headers.get('cache-control')).toContain('immutable');
  });
});

describe('Built assist HTML SRI verification (H4)', () => {
  it(
    'verifies every script and stylesheet in built assist HTML entries has matching sha384 integrity',
    () => {
      const entries = [
        join(DIST_DIR, 'src', 'assist', 'rep', 'index.html'),
        join(DIST_DIR, 'src', 'assist', 'console', 'index.html'),
      ];
      if (!entries.every((p) => existsSync(p))) {
        const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
        execFileSync(npmBin, ['run', 'build'], {
          cwd: ROOT_DIR,
          stdio: 'pipe',
        });
      }
      for (const p of entries) {
        expect(existsSync(p), `built assist HTML missing: ${p}`).toBe(true);
      }

    for (const htmlPath of entries) {
      const html = readFileSync(htmlPath, 'utf8');
      const tags = [
        ...html.matchAll(/<script\b[^>]*\bsrc="(\/assets\/[^"]+)"[^>]*>/g),
        ...html.matchAll(/<link\b[^>]*\bhref="(\/assets\/[^"]+)"[^>]*>/g),
      ];
      expect(tags.length, `${htmlPath} must reference built assets`).toBeGreaterThan(0);
      for (const match of tags) {
        const tag = match[0];
        const assetUrl = match[1];
        const integrityMatch = tag.match(/\bintegrity="(sha384-[A-Za-z0-9+/=]+)"/);
        expect(integrityMatch, `${tag} missing sha384 integrity`).not.toBeNull();
        const assetPath = join(DIST_DIR, assetUrl.slice(1));
        expect(existsSync(assetPath), `asset ${assetUrl} must exist`).toBe(true);
        const actualHash = `sha384-${createHash('sha384').update(readFileSync(assetPath)).digest('base64')}`;
        expect(integrityMatch![1], `SRI mismatch for ${assetUrl}`).toBe(actualHash);
      }
      }
    },
    120_000,
  );
});
