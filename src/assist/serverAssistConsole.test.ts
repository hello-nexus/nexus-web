// @vitest-environment node
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request as httpRequest, type IncomingHttpHeaders, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../server.js';

async function startServer(distDir: string): Promise<{ server: Server; port: number }> {
  const app = createApp({
    distDir,
    apiOrigin: 'https://api.example.test',
    relayOrigins: 'wss://relay.example.test',
  });
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: typeof addr === 'object' && addr ? addr.port : 0 });
    });
  });
}

async function httpGet(
  port: number,
  host: string,
  path: string,
): Promise<{ status: number; headers: IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ hostname: '127.0.0.1', port, path, method: 'GET', headers: { Host: host } }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () =>
        resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }),
      );
    });
    req.on('error', reject);
    req.end();
  });
}

function directive(csp: string, name: string): string[] {
  const hit = csp.split(';').map((d) => d.trim()).find((d) => d.startsWith(`${name} `));
  return hit ? hit.split(/\s+/).slice(1) : [];
}

describe('server.js console origin', () => {
  let distDir = '';
  let server: Server | null = null;
  let port = 0;

  beforeAll(async () => {
    distDir = mkdtempSync(join(tmpdir(), 'nexus-assist-server-'));
    mkdirSync(join(distDir, 'src', 'assist', 'console'), { recursive: true });
    mkdirSync(join(distDir, 'src', 'assist', 'rep'), { recursive: true });
    mkdirSync(join(distDir, 'fonts'), { recursive: true });
    writeFileSync(join(distDir, 'src', 'assist', 'console', 'index.html'), '<html>console</html>');
    writeFileSync(join(distDir, 'src', 'assist', 'rep', 'index.html'), '<html>rep</html>');
    writeFileSync(join(distDir, 'fonts', 'Inter.woff2'), 'font');
    ({ server, port } = await startServer(distDir));
  });

  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server?.close(() => resolve()));
    if (distDir) rmSync(distDir, { recursive: true, force: true });
  });

  it('allows only the relay-side connect sources, blob and data images, and local fonts', async () => {
    const res = await httpGet(port, 'assist-console.hellonexus.com', '/');
    expect(res.status).toBe(200);
    const csp = String(res.headers['content-security-policy']);
    expect(directive(csp, 'default-src')).toEqual(["'none'"]);
    expect(directive(csp, 'script-src')).toEqual(["'self'"]);
    expect(directive(csp, 'img-src')).toEqual(['blob:', 'data:']);
    expect(directive(csp, 'font-src')).toEqual(["'self'"]);
    expect(directive(csp, 'connect-src')).toEqual([
      "'self'",
      'https://api.example.test',
      'wss://relay.example.test',
    ]);
    expect(directive(csp, 'media-src')).toEqual([]);
    expect(directive(csp, 'frame-src')).toEqual([]);
    expect(csp).not.toContain('unsafe-eval');
    expect(directive(csp, 'frame-ancestors')).toEqual(['https://assist.hellonexus.com']);
    expect(res.headers['cross-origin-opener-policy']).toBe('same-origin');
    expect(res.headers['x-frame-options']).toBeUndefined();
  });

  it('keeps the page meta policy in step with the served header', async () => {
    const html = readFileSync(join(__dirname, 'console', 'index.html'), 'utf8');
    const meta = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(html)?.[1] ?? '';
    const header = String((await httpGet(port, 'assist-console.hellonexus.com', '/')).headers['content-security-policy']);
    for (const name of ['default-src', 'script-src', 'style-src', 'img-src', 'font-src', 'base-uri', 'form-action', 'object-src']) {
      expect(directive(meta, name), name).toEqual(directive(header, name));
    }
    expect(directive(meta, 'frame-src')).toEqual([]);
    expect(directive(meta, 'media-src')).toEqual([]);
  });

  it('serves fonts on the console host and nothing from the retired dashboard paths on assist hosts', async () => {
    expect((await httpGet(port, 'assist-console.hellonexus.com', '/fonts/Inter.woff2')).status).toBe(200);
    for (const host of ['assist-console.hellonexus.com', 'assist.hellonexus.com']) {
      expect((await httpGet(port, host, '/assist-dashboard/assist-dashboard.js')).status, host).toBe(404);
    }
    expect((await httpGet(port, 'assist-console.hellonexus.com', '/assets/devices/y70.svg')).status).toBe(404);
  });

  it.each([
    '/%73rc/assist/rep/index.html', '/src/%61ssist/console/index.html', '/src%2Fassist%2Frep%2Findex.html',
    '//src/assist/rep/index.html', '/src//assist/rep/index.html', '/x/../src/assist/rep/index.html',
    '/%2e/src/assist/rep/index.html', '/x/%2e%2e/src/assist/console/index.html', '/SRC/Assist/rep/index.html',
    '/%73rc/assist', '/%73rc/assist/rep/',
  ])('answers 404 for the spelling %s on every ordinary host', async (path) => {
    for (const host of ['my.hellonexus.com', 'hellonexus.com', 'localhost']) {
      const res = await httpGet(port, host, path);
      expect(res.status, host).toBe(404);
      expect(res.body).not.toMatch(/<html>(?:rep|console)/);
    }
  });

  it('keeps built assist sources unreachable on ordinary hosts', async () => {
    expect((await httpGet(port, 'hellonexus.com', '/src/assist/console/index.html')).status).toBe(404);
  });
});
