import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request as httpRequest, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../server.js';

const PROD_REP = 'https://assist.hellonexus.com';
const PROD_CONSOLE = 'https://console.assist.hellonexus.com';

describe('assist frame policy is fixed, never derived from the request', () => {
  const servers: Server[] = [];
  let dist: string;

  beforeAll(() => {
    dist = mkdtempSync(join(tmpdir(), 'assist-frame-'));
    for (const side of ['rep', 'console']) {
      mkdirSync(join(dist, 'src', 'assist', side), { recursive: true });
      writeFileSync(join(dist, 'src', 'assist', side, 'index.html'), '<html></html>');
    }
  });

  afterAll(async () => {
    await Promise.all(servers.map((s) => new Promise<void>((r) => s.close(() => r()))));
    rmSync(dist, { recursive: true, force: true });
  });

  async function serve(options: Record<string, string> = {}) {
    const server = createServer(createApp({ distDir: dist, ...options }));
    servers.push(server);
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('no port');
    return (host: string, headers: Record<string, string> = {}) =>
      new Promise<{ csp: string; xfo: string | undefined }>((resolve, reject) => {
        const req = httpRequest(
          { hostname: '127.0.0.1', port: addr.port, path: '/', headers: { Host: host, ...headers } },
          (res) => {
            res.resume();
            res.on('end', () =>
              resolve({
                csp: String(res.headers['content-security-policy'] ?? ''),
                xfo: res.headers['x-frame-options'] as string | undefined,
              }),
            );
          },
        );
        req.on('error', reject);
        req.end();
      });
  }

  it('uses the production origins on the production hosts', async () => {
    const get = await serve();
    const con = await get('console.assist.hellonexus.com');
    expect(con.csp).toContain(`frame-ancestors ${PROD_REP};`);
    expect(con.xfo).toBeUndefined();
    const rep = await get('assist.hellonexus.com');
    expect(rep.csp).toContain(`frame-src ${PROD_CONSOLE};`);
    expect(rep.csp).toContain("frame-ancestors 'none'");
    expect(rep.xfo).toBe('DENY');
  });

  it('is unchanged by a Host with a port or a spoofed forwarded protocol or host', async () => {
    const get = await serve();
    const withPort = await get('console.assist.hellonexus.com:9400');
    expect(withPort.csp).toContain(`frame-ancestors ${PROD_REP};`);
    const spoofed = await get('console.assist.hellonexus.com', {
      'X-Forwarded-Proto': 'http',
      'X-Forwarded-Host': 'evil.example',
      Forwarded: 'proto=http;host=evil.example',
    });
    expect(spoofed.csp).toContain(`frame-ancestors ${PROD_REP};`);
    expect(spoofed.csp).not.toContain('evil.example');
    expect(spoofed.csp).not.toContain('http://');
    const repSpoofed = await get('assist.hellonexus.com', { 'X-Forwarded-Proto': 'http' });
    expect(repSpoofed.csp).toContain(`frame-src ${PROD_CONSOLE};`);
  });

  it('honors https overrides and an explicit localhost, and ignores other http or malformed values', async () => {
    const lab = await serve({
      repOrigin: 'https://assist.test:18445',
      consoleOrigin: 'https://console.assist.test:18446',
    });
    expect((await lab('console.assist.hellonexus.com')).csp).toContain('frame-ancestors https://assist.test:18445;');
    expect((await lab('assist.hellonexus.com')).csp).toContain('frame-src https://console.assist.test:18446;');

    const local = await serve({
      repOrigin: 'http://assist.localhost:9400',
      consoleOrigin: 'http://console.assist.localhost:9400',
    });
    expect((await local('console.assist.localhost')).csp).toContain('frame-ancestors http://assist.localhost:9400;');

    const bad = await serve({
      repOrigin: 'http://assist.example.com',
      consoleOrigin: 'https://user:pw@console.example.com',
    });
    expect((await bad('console.assist.hellonexus.com')).csp).toContain(`frame-ancestors ${PROD_REP};`);
    expect((await bad('assist.hellonexus.com')).csp).toContain(`frame-src ${PROD_CONSOLE};`);
  });
});
