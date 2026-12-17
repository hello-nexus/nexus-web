import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request as httpRequest, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../server.js';

const PROD_REP = 'https://assist.hellonexus.com';
const PROD_CONSOLE = 'https://assist-console.hellonexus.com';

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
      new Promise<{ csp: string; xfo: string | undefined; hsts: string | undefined }>((resolve, reject) => {
        const req = httpRequest(
          { hostname: '127.0.0.1', port: addr.port, path: '/', headers: { Host: host, ...headers } },
          (res) => {
            res.resume();
            res.on('end', () =>
              resolve({
                csp: String(res.headers['content-security-policy'] ?? ''),
                xfo: res.headers['x-frame-options'] as string | undefined,
                hsts: res.headers['strict-transport-security'] as string | undefined,
              }),
            );
          },
        );
        req.on('error', reject);
        req.end();
      });
  }

  it('uses the production origins and HSTS on the production hosts, and omits HSTS on localhost', async () => {
    const get = await serve();
    const con = await get('assist-console.hellonexus.com');
    expect(con.csp).toContain(`frame-ancestors ${PROD_REP};`);
    expect(con.xfo).toBeUndefined();
    expect(con.hsts).toBe('max-age=31536000');
    const rep = await get('assist.hellonexus.com');
    expect(rep.csp).toContain(`frame-src ${PROD_CONSOLE};`);
    expect(rep.csp).toContain("frame-ancestors 'none'");
    expect(rep.xfo).toBe('DENY');
    expect(rep.hsts).toBe('max-age=31536000');

    expect((await get('assist.localhost')).hsts).toBeUndefined();
    expect((await get('assist-console.localhost')).hsts).toBeUndefined();
  });

  it('is unchanged by a Host with a port or a spoofed forwarded protocol or host', async () => {
    const get = await serve();
    const withPort = await get('assist-console.hellonexus.com:9400');
    expect(withPort.csp).toContain(`frame-ancestors ${PROD_REP};`);
    const spoofed = await get('assist-console.hellonexus.com', {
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
      consoleOrigin: 'https://assist-console.test:18446',
    });
    expect((await lab('assist-console.hellonexus.com')).csp).toContain('frame-ancestors https://assist.test:18445;');
    expect((await lab('assist.hellonexus.com')).csp).toContain('frame-src https://assist-console.test:18446;');

    const local = await serve({
      repOrigin: 'http://assist.localhost:9400',
      consoleOrigin: 'http://assist-console.localhost:9400',
    });
    expect((await local('assist-console.localhost')).csp).toContain('frame-ancestors http://assist.localhost:9400;');

    const bad = await serve({
      repOrigin: 'http://assist.example.com',
      consoleOrigin: 'https://user:pw@console.example.com',
    });
    expect((await bad('assist-console.hellonexus.com')).csp).toContain(`frame-ancestors ${PROD_REP};`);
    expect((await bad('assist.hellonexus.com')).csp).toContain(`frame-src ${PROD_CONSOLE};`);
  });

  it('falls back to VITE_ASSIST_REP_ORIGIN and VITE_ASSIST_CONSOLE_ORIGIN when ASSIST_* vars are unset', async () => {
    const prev = {
      aRep: process.env.ASSIST_REP_ORIGIN,
      aCon: process.env.ASSIST_CONSOLE_ORIGIN,
      vRep: process.env.VITE_ASSIST_REP_ORIGIN,
      vCon: process.env.VITE_ASSIST_CONSOLE_ORIGIN,
    };
    delete process.env.ASSIST_REP_ORIGIN;
    delete process.env.ASSIST_CONSOLE_ORIGIN;
    process.env.VITE_ASSIST_REP_ORIGIN = 'https://assist-stage.hellonexus.com';
    process.env.VITE_ASSIST_CONSOLE_ORIGIN = 'https://console-stage.hellonexus.com';
    try {
      const get = await serve();
      expect((await get('assist-console.hellonexus.com')).csp).toContain(
        'frame-ancestors https://assist-stage.hellonexus.com;',
      );
      expect((await get('assist.hellonexus.com')).csp).toContain(
        'frame-src https://console-stage.hellonexus.com;',
      );
    } finally {
      for (const [k, v] of [
        ['ASSIST_REP_ORIGIN', prev.aRep],
        ['ASSIST_CONSOLE_ORIGIN', prev.aCon],
        ['VITE_ASSIST_REP_ORIGIN', prev.vRep],
        ['VITE_ASSIST_CONSOLE_ORIGIN', prev.vCon],
      ] as const) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });
});
