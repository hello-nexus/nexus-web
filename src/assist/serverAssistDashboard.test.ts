// @vitest-environment node
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request as httpRequest, type IncomingHttpHeaders, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../server.js';

async function startServer(distDir: string): Promise<{ server: Server; port: number }> {
  const app = createApp({ distDir });
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolve({ server, port });
    });
  });
}

async function httpGet(
  port: number,
  host: string,
  path: string,
): Promise<{ status: number; headers: IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method: 'GET',
        headers: { Host: host },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('error', reject);
    req.end();
  });
}

describe('server.js assist-dashboard host-gating and asset isolation', () => {
  let distDir = '';
  let server: Server | null = null;
  let port = 0;

  beforeAll(async () => {
    distDir = mkdtempSync(join(tmpdir(), 'nexus-assist-server-'));
    mkdirSync(join(distDir, 'assist-dashboard'), { recursive: true });
    mkdirSync(join(distDir, 'assets', 'devices'), { recursive: true });
    mkdirSync(join(distDir, 'src', 'assist', 'console'), { recursive: true });
    mkdirSync(join(distDir, 'src', 'assist', 'rep'), { recursive: true });

    writeFileSync(join(distDir, 'src', 'assist', 'console', 'index.html'), '<html>console</html>');
    writeFileSync(join(distDir, 'src', 'assist', 'rep', 'index.html'), '<html>rep</html>');
    writeFileSync(join(distDir, 'assist-dashboard', 'assist-dashboard.js'), 'export function mount() {}');
    writeFileSync(join(distDir, 'assist-dashboard', 'assist-dashboard.css'), 'body{}');
    writeFileSync(join(distDir, 'assist-dashboard', 'unlisted.js'), 'secret');
    writeFileSync(
      join(distDir, 'assist-dashboard', 'manifest.json'),
      JSON.stringify({
        entry: '/assist-dashboard/assist-dashboard.js',
        css: '/assist-dashboard/assist-dashboard.css',
        files: [
          '/assist-dashboard/assist-dashboard.js',
          '/assist-dashboard/assist-dashboard.css',
          '/assist-dashboard/manifest.json',
        ],
      }),
    );
    writeFileSync(join(distDir, 'assets', 'devices', 'y70.svg'), '<svg></svg>');

    const started = await startServer(distDir);
    server = started.server;
    port = started.port;
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve) => server?.close(() => resolve()));
    }
    if (distDir) {
      rmSync(distDir, { recursive: true, force: true });
    }
  });

  it('serves manifest, entry, css, and device SVGs on console host with assist security headers', async () => {
    for (const path of [
      '/assist-dashboard/manifest.json',
      '/assist-dashboard/assist-dashboard.js',
      '/assist-dashboard/assist-dashboard.css',
      '/assets/devices/y70.svg',
    ]) {
      const res = await httpGet(port, 'console.assist.hellonexus.com', path);
      expect(res.status, `${path} should be 200 on console host`).toBe(200);
      expect(res.headers['cross-origin-opener-policy']).toBe('same-origin');
      // Only the rep origin may frame the console.
      expect(res.headers['x-frame-options']).toBeUndefined();
      expect(String(res.headers['content-security-policy'] ?? '')).toContain('frame-ancestors https://assist.hellonexus.com;');
      expect(String(res.headers['content-security-policy'] ?? '')).toContain("default-src 'none'");
    }

    // Unlisted file under /assist-dashboard/ must 404 even on console host.
    const unlisted = await httpGet(port, 'console.assist.hellonexus.com', '/assist-dashboard/unlisted.js');
    expect(unlisted.status).toBe(404);
  });

  it('returns 404 for /assist-dashboard/* on rep host and all non-assist hosts (L1)', async () => {
    for (const host of ['assist.hellonexus.com', 'hellonexus.com', 'my.hellonexus.com', 'localhost']) {
      const jsRes = await httpGet(port, host, '/assist-dashboard/assist-dashboard.js');
      expect(jsRes.status, `/assist-dashboard.js must 404 on ${host}`).toBe(404);
      const manifestRes = await httpGet(port, host, '/assist-dashboard/manifest.json');
      expect(manifestRes.status, `/assist-dashboard/manifest.json must 404 on ${host}`).toBe(404);
    }

    // /src/assist/* must also 404 on non-assist hosts.
    const srcRes = await httpGet(port, 'hellonexus.com', '/src/assist/console/index.html');
    expect(srcRes.status).toBe(404);
  });
});
