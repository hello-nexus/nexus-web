import express from 'express';
import compression from 'compression';
import { existsSync, readdirSync, readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { basename, dirname, join, resolve, sep } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const port = process.env.PORT || 3000;

function parseExactHttpsOrigin(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:' || !u.hostname || u.username || u.password) return null;
    return u.origin;
  } catch {
    return null;
  }
}

function parseExactHttpOrigin(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    if ((u.protocol !== 'https:' && u.protocol !== 'http:') || !u.hostname || u.username || u.password) {
      return null;
    }
    return u.origin;
  } catch {
    return null;
  }
}

function parseExactWssOrigins(rawList) {
  const items = Array.isArray(rawList)
    ? rawList
    : String(rawList || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
  const out = [];
  for (const item of items) {
    try {
      const u = new URL(item);
      const host = u.hostname.toLowerCase();
      if (
        u.protocol !== 'wss:' ||
        !host ||
        host === 'localhost' ||
        host.endsWith('.localhost') ||
        host.includes(':') ||
        /^\d{1,3}(\.\d{1,3}){3}$/.test(host) ||
        u.username ||
        u.password
      ) {
        continue;
      }
      const origin = `wss://${host}${u.port ? `:${u.port}` : ''}`;
      if (!out.includes(origin)) out.push(origin);
    } catch {
      // Ignore malformed origin.
    }
  }
  return out;
}

function extractHtmlAssets(htmlPath) {
  if (!existsSync(htmlPath)) return [];
  const html = readFileSync(htmlPath, 'utf8');
  const assets = new Set();
  for (const match of html.matchAll(/\b(?:src|href)="(\/assets\/[^"]+)"/g)) {
    assets.add(match[1]);
  }
  return Array.from(assets);
}

function loadAssistDashboardFiles(distDir) {
  const manifestPath = join(distDir, 'assist-dashboard', 'manifest.json');
  if (!existsSync(manifestPath)) return new Set();
  try {
    const raw = JSON.parse(readFileSync(manifestPath, 'utf8'));
    if (Array.isArray(raw.files)) {
      const files = new Set(
        raw.files.filter((f) => typeof f === 'string' && f.startsWith('/assist-dashboard/')),
      );
      files.add('/assist-dashboard/manifest.json');
      return files;
    }
  } catch {
    // Fail closed if manifest is malformed.
  }
  return new Set();
}

function loadDeviceIconFiles(distDir) {
  const iconsDir = join(distDir, 'assets', 'devices');
  if (!existsSync(iconsDir)) return new Set();
  try {
    return new Set(
      readdirSync(iconsDir)
        .filter((f) => f.endsWith('.svg') && !f.includes('/') && !f.includes('\\') && !f.includes('..'))
        .map((f) => `/assets/devices/${f}`),
    );
  } catch {
    return new Set();
  }
}

function loadFontFiles(distDir) {
  const fontsDir = join(distDir, 'fonts');
  const out = new Set();
  if (!existsSync(fontsDir)) return out;
  const walk = (dir, prefix) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.includes('..') || entry.name.includes('/') || entry.name.includes('\\')) continue;
      const full = join(dir, entry.name);
      const urlPath = `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        walk(full, urlPath);
      } else if (entry.isFile() && /\.(?:woff2?|ttf|otf)$/i.test(entry.name)) {
        out.add(urlPath);
      }
    }
  };
  try {
    walk(fontsDir, '/fonts');
  } catch {
    // Fail closed if unreadable.
  }
  return out;
}

function loadAssistManifest(distDir) {
  const assistDashboard = loadAssistDashboardFiles(distDir);
  const deviceIcons = loadDeviceIconFiles(distDir);
  const fontFiles = loadFontFiles(distDir);
  const manifestPath = join(distDir, 'assist-asset-manifest.json');
  if (existsSync(manifestPath)) {
    try {
      const raw = JSON.parse(readFileSync(manifestPath, 'utf8'));
      return {
        rep: new Set(Array.isArray(raw.rep) ? raw.rep : []),
        console: new Set(Array.isArray(raw.console) ? raw.console : []),
        assistDashboard,
        deviceIcons,
        fontFiles,
        apiOrigin: parseExactHttpsOrigin(raw.apiOrigin) ?? 'https://api.hellonexus.com',
        directoryOrigin: parseExactHttpsOrigin(raw.directoryOrigin),
        relayOrigins: parseExactWssOrigins(raw.relayOrigins),
      };
    } catch {
      // Fall through to HTML parsing fallback.
    }
  }
  return {
    rep: new Set(extractHtmlAssets(join(distDir, 'src', 'assist', 'rep', 'index.html'))),
    console: new Set(extractHtmlAssets(join(distDir, 'src', 'assist', 'console', 'index.html'))),
    assistDashboard,
    deviceIcons,
    fontFiles,
    apiOrigin: 'https://api.hellonexus.com',
    directoryOrigin: null,
    relayOrigins: ['wss://relay.hellonexus.com'],
  };
}

function hostOf(req) {
  return String(req.headers.host || '').split(':')[0].toLowerCase();
}

function isMySystemHost(req) {
  const host = hostOf(req);
  return host === 'my.hellonexus.com' || host === 'my.localhost';
}

function isAssistRepHost(req) {
  const host = hostOf(req);
  return host === 'assist.hellonexus.com' || host === 'assist.localhost';
}

function isAssistConsoleHost(req) {
  const host = hostOf(req);
  return host === 'console.assist.hellonexus.com' || host === 'console.assist.localhost';
}

// The rep page embeds the console origin in a frame (it hosts the customer
// code field, so the secret digits never reach the rep origin). Each side
// names the other exactly: the console may be framed only by the rep origin,
// and the rep page may frame only the console origin. Everything else keeps
// frame-ancestors 'none' plus X-Frame-Options DENY.
function assistPeerOrigins(req, overrides) {
  const host = String(req.headers.host || '').toLowerCase();
  const fwd = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const proto = fwd === 'https' || fwd === 'http' ? fwd : req.protocol;
  const hostOk = /^[a-z0-9.-]+(:\d{1,5})?$/.test(host);
  const onConsole = host.startsWith('console.');
  const derivedRep = hostOk ? `${proto}://${onConsole ? host.slice('console.'.length) : host}` : null;
  const derivedConsole = hostOk ? `${proto}://${onConsole ? host : `console.${host}`}` : null;
  return {
    repOrigin: overrides.repOrigin ?? derivedRep,
    consoleOrigin: overrides.consoleOrigin ?? derivedConsole,
  };
}

function setAssistSecurityHeaders(res, csp) {
  res.setHeader('Content-Security-Policy', csp);
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  if (csp.includes("frame-ancestors 'none'")) {
    res.setHeader('X-Frame-Options', 'DENY');
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
}

export function createApp(options = {}) {
  const distDir = options.distDir ?? join(__dirname, 'dist');
  const manifest = loadAssistManifest(distDir);
  const apiOrigin =
    parseExactHttpsOrigin(options.apiOrigin ?? process.env.ASSIST_API_ORIGIN ?? process.env.VITE_API_URL) ??
    manifest.apiOrigin;
  const directoryOrigin =
    parseExactHttpsOrigin(
      options.directoryUrl ?? process.env.ASSIST_DIRECTORY_URL ?? process.env.VITE_ASSIST_DIRECTORY_URL,
    ) ?? manifest.directoryOrigin;
  const envRelayOrigins = parseExactWssOrigins(
    options.relayOrigins ?? process.env.ASSIST_RELAY_ORIGINS ?? process.env.VITE_ASSIST_RELAY_ORIGINS,
  );
  const relayOrigins =
    envRelayOrigins.length > 0
      ? envRelayOrigins
      : manifest.relayOrigins.length > 0
        ? manifest.relayOrigins
        : ['wss://relay.hellonexus.com'];

  const peerOverrides = {
    repOrigin: parseExactHttpOrigin(options.repOrigin ?? process.env.ASSIST_REP_ORIGIN),
    consoleOrigin: parseExactHttpOrigin(options.consoleOrigin ?? process.env.ASSIST_CONSOLE_ORIGIN),
  };
  const assistRepCspFor = (req) => {
    const { consoleOrigin } = assistPeerOrigins(req, peerOverrides);
    const frameSrc = consoleOrigin ? `frame-src ${consoleOrigin}; ` : '';
    return `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self' ${apiOrigin}; ${frameSrc}base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'none';`;
  };

  const consoleConnectSources = ["'self'", apiOrigin];
  if (directoryOrigin && !consoleConnectSources.includes(directoryOrigin)) {
    consoleConnectSources.push(directoryOrigin);
  }
  for (const ro of relayOrigins) {
    if (!consoleConnectSources.includes(ro)) consoleConnectSources.push(ro);
  }
  const assistConsoleCspFor = (req) => {
    const { repOrigin } = assistPeerOrigins(req, peerOverrides);
    const ancestors = repOrigin ?? "'none'";
    return `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src ${consoleConnectSources.join(' ')}; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors ${ancestors};`;
  };

  const app = express();

  app.use(compression());

  // Strict host-gating for Remote Assist origins BEFORE any dashboard, marketing,
  // redirect, or static middleware. On assist hosts, only that host's own built
  // HTML entry and its exact built /assets/* files are reachable, and every
  // response (including 404s, 405s, and errors) carries full assist security headers.
  app.use((req, res, next) => {
    const repHost = isAssistRepHost(req);
    const consoleHost = isAssistConsoleHost(req);
    if (!repHost && !consoleHost) {
      return next();
    }

    const csp = repHost ? assistRepCspFor(req) : assistConsoleCspFor(req);
    setAssistSecurityHeaders(res, csp);

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.status(405).type('text/plain').send('Method Not Allowed');
      return;
    }

    const entryFile = repHost
      ? join('src', 'assist', 'rep', 'index.html')
      : join('src', 'assist', 'console', 'index.html');
    const allowedAssets = repHost ? manifest.rep : manifest.console;

    if (req.path === '/') {
      res.sendFile(entryFile, { root: distDir }, (err) => {
        if (err && !res.headersSent) {
          setAssistSecurityHeaders(res, csp);
          const status = err.statusCode || 500;
          const body = status === 404 ? 'Not Found' : 'Internal Server Error';
          res.status(status).type('text/plain').send(body);
        }
      });
      return;
    }

    if (req.path.startsWith('/assets/') && allowedAssets.has(req.path)) {
      res.sendFile(req.path.slice(1), { root: distDir }, (err) => {
        if (err && !res.headersSent) {
          setAssistSecurityHeaders(res, csp);
          const status = err.statusCode || 404;
          const body = status === 404 ? 'Not Found' : 'Internal Server Error';
          res.status(status).type('text/plain').send(body);
        }
      });
      return;
    }

    if (consoleHost && req.path.startsWith('/assist-dashboard/') && manifest.assistDashboard.has(req.path)) {
      res.sendFile(req.path.slice(1), { root: distDir }, (err) => {
        if (err && !res.headersSent) {
          setAssistSecurityHeaders(res, csp);
          const status = err.statusCode || 404;
          const body = status === 404 ? 'Not Found' : 'Internal Server Error';
          res.status(status).type('text/plain').send(body);
        }
      });
      return;
    }

    if (consoleHost && req.path.startsWith('/assets/devices/') && manifest.deviceIcons.has(req.path)) {
      res.sendFile(req.path.slice(1), { root: distDir }, (err) => {
        if (err && !res.headersSent) {
          setAssistSecurityHeaders(res, csp);
          const status = err.statusCode || 404;
          const body = status === 404 ? 'Not Found' : 'Internal Server Error';
          res.status(status).type('text/plain').send(body);
        }
      });
      return;
    }

    if (req.path.startsWith('/fonts/') && manifest.fontFiles.has(req.path)) {
      res.sendFile(req.path.slice(1), { root: distDir }, (err) => {
        if (err && !res.headersSent) {
          setAssistSecurityHeaders(res, csp);
          const status = err.statusCode || 404;
          const body = status === 404 ? 'Not Found' : 'Internal Server Error';
          res.status(status).type('text/plain').send(body);
        }
      });
      return;
    }

    res.status(404).type('text/plain').send('Not Found');
  });

  // Never serve assist-only built entries or bundles on non-assist hosts
  // (hellonexus.com, my.hellonexus.com, localhost) where assist CSP headers
  // are not applied.
  app.use((req, res, next) => {
    if (
      req.path === '/assist-dashboard' ||
      req.path.startsWith('/assist-dashboard/') ||
      req.path === '/src/assist' ||
      req.path.startsWith('/src/assist/')
    ) {
      res.status(404).type('text/plain').send('Not Found');
      return;
    }
    next();
  });

  // Apple's CDN fetches /.well-known/apple-app-site-association without a file
  // extension; without an explicit route, express.static skips dotfile dirs and
  // the SPA catchall returns index.html, breaking Universal Links. The explicit
  // route also forces Content-Type: application/json (the file has no extension
  // so mime detection would otherwise pick application/octet-stream).
  app.get('/.well-known/apple-app-site-association', (_req, res) => {
    res.set('Cache-Control', 'public, max-age=3600');
    res.type('application/json');
    res.sendFile(join(distDir, '.well-known', 'apple-app-site-association'), {
      dotfiles: 'allow',
    });
  });

  // Android App Links fetch /.well-known/assetlinks.json - same dotfile-dir
  // problem as the Apple file above: express.static skips it and the SPA
  // catchall returns index.html, so Play can't verify the link.
  app.get('/.well-known/assetlinks.json', (_req, res) => {
    res.set('Cache-Control', 'public, max-age=3600');
    res.type('application/json');
    res.sendFile(join(distDir, '.well-known', 'assetlinks.json'), {
      dotfiles: 'allow',
    });
  });

// Public installer download redirects. The actual binaries live in
// hello-nexus/nexus (a separate public repo). The per-OS routes are the
// canonical URLs marketing material hands out - they never change across
// versions. Each 302s to the newest downloadable release's asset, resolved
// via the GitHub API: the latest stable when one exists, otherwise the
// newest prerelease (no stable has shipped yet, so GitHub's static
// `latest/download/<asset>` alias 404s; it remains the fallback when the
// API is unreachable so a stable-era outage degrades gracefully).
// `Cache-Control: no-store` prevents Cloudflare (in front of hellonexus.com)
// from pinning a stale Location header.
const RELEASES_BASE = 'https://github.com/hello-nexus/nexus/releases/latest/download';
const RELEASES_API = 'https://api.github.com/repos/hello-nexus/nexus/releases?per_page=15';
const DOWNLOAD_ASSETS = {
  windows: 'Nexus-Setup.exe',
  macos: 'Nexus.dmg',
  linux: 'Nexus-Linux-x64.tar.gz',
};
const RELEASE_CACHE_MS = 10 * 60_000;
// A failed refresh keeps serving the last-good data and retries sooner - the
// static-alias fallback 404s while no stable release exists, so nulling the
// cache on a blip would re-break every download for the full TTL.
const RELEASE_RETRY_MS = 60_000;
const RELEASE_API_TIMEOUT_MS = 3000;
let releaseCache = { data: null, expiresAt: 0 };
let releaseRefresh = null;

// { byName, sizeByName, version } for the newest downloadable release, or null.
// byName maps asset name -> download URL, sizeByName maps asset name -> byte
// size, version is the release tag. One API poll feeds both the /download
// redirect and /download/manifest, so the two never disagree.
async function fetchReleaseData() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), RELEASE_API_TIMEOUT_MS);
  try {
    const res = await fetch(RELEASES_API, {
      signal: controller.signal,
      headers: { accept: 'application/vnd.github+json' },
    });
    if (!res.ok) return null;
    // Only releases carrying every per-OS asset qualify - a release caught
    // mid-CI-upload must not become the redirect target.
    const wanted = Object.values(DOWNLOAD_ASSETS);
    const usable = (await res.json()).filter((r) => !r.draft
      && wanted.every((name) => r.assets?.some((a) => a.name === name)));
    const pick = usable.find((r) => !r.prerelease) ?? usable[0];
    if (!pick) return null;
    return {
      byName: Object.fromEntries(pick.assets.map((a) => [a.name, a.browser_download_url])),
      sizeByName: Object.fromEntries(pick.assets.map((a) => [a.name, a.size])),
      version: typeof pick.tag_name === 'string' ? pick.tag_name : null,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Release data for the newest downloadable release, or null when the API has
// never answered (callers fall back to the static alias). Concurrent expiries
// share one in-flight refresh (unauthenticated GitHub API allows 60 req/h/IP).
async function resolveReleaseData() {
  if (releaseCache.expiresAt > Date.now()) return releaseCache.data;
  releaseRefresh ??= fetchReleaseData().then((data) => {
    releaseCache = data
      ? { data, expiresAt: Date.now() + RELEASE_CACHE_MS }
      : { data: releaseCache.data, expiresAt: Date.now() + RELEASE_RETRY_MS };
    releaseRefresh = null;
    return releaseCache.data;
  });
  return releaseRefresh;
}

async function redirectToAsset(res, os) {
  const assetName = DOWNLOAD_ASSETS[os];
  const data = await resolveReleaseData();
  res.set('Cache-Control', 'no-store');
  return res.redirect(data?.byName?.[assetName] ?? `${RELEASES_BASE}/${assetName}`);
}

  // Bare /download serves the marketing downloads page (all platforms +
  // version); the SPA-shell fallthrough below routes it in the site bundle.
  app.get(['/download', '/downloads'], (_req, res) => {
    res.set('Cache-Control', 'no-cache');
    res.sendFile(join('site', 'index.html'), { root: distDir });
  });

app.get(['/download/win', '/download/windows', '/downloads/win', '/downloads/windows'],
  (_req, res) => redirectToAsset(res, 'windows'));
app.get(['/download/mac', '/download/macos', '/downloads/mac', '/downloads/macos'],
  (_req, res) => redirectToAsset(res, 'macos'));
app.get(['/download/linux', '/downloads/linux'],
  (_req, res) => redirectToAsset(res, 'linux'));

// Version + per-OS installer byte size for the release the /download/<os>
// redirects resolve to, from the same cache (no extra GitHub call). The
// download cards render it under each button. no-store keeps Cloudflare from
// pinning it, matching the redirects. version/size are null until the API
// first answers, so the cards degrade to no caption.
app.get('/download/manifest', async (_req, res) => {
  const data = await resolveReleaseData();
  const sizeFor = (os) => data?.sizeByName?.[DOWNLOAD_ASSETS[os]] ?? null;
  res.set('Cache-Control', 'no-store');
  res.json({
    version: data?.version ?? null,
    assets: {
      windows: { size: sizeFor('windows') },
      macos: { size: sizeFor('macos') },
      linux: { size: sizeFor('linux') },
    },
  });
});

// Account pages and public profiles live on the Build portal; hand these
// paths over with the query intact. The emailed verify/recover landings
// (/auth/*) stay in this SPA.
const BUILD_ORIGIN = 'https://build.hellonexus.com';
app.get(['/login', '/register', '/recover', '/account', '/u', '/u/:username'], (req, res) => {
  // Only the path and query travel: an absolute-form request target would
  // otherwise be glued onto the origin as-is.
  const { pathname, search } = new URL(req.originalUrl, BUILD_ORIGIN);
  res.redirect(302, `${BUILD_ORIGIN}${pathname}${search}`);
});

  // Host-routed root: my.hellonexus.com (and my.localhost for local prod
  // preview - browsers resolve *.localhost to loopback) is the app surface and
  // gets the SPA shell; every other host (hellonexus.com, www, the Railway
  // internal domain, plain localhost) gets the marketing page. ONLY `/` is
  // host-dependent - every deeper path (/r/pair, /panel/phone, /auth/*,
  // /download*, .well-known) keeps serving identically on all hosts:
  // relay-paired phones hold session tokens under the hellonexus.com origin,
  // QR codes and account emails embed hellonexus.com URLs.
  app.get('/', (req, res) => {
    res.set('Cache-Control', 'no-cache');
    const file = isMySystemHost(req) ? 'index.html' : join('site', 'index.html');
    res.sendFile(file, { root: distDir });
  });

  app.use(express.static(distDir, {
    maxAge: '1d',
    setHeaders: (res, filePath) => {
      // Vite emits content-hashed build outputs FLAT in dist/assets/ (e.g.
      // index-B3qUJaPz.js); the URL changes whenever the bytes do, so cache them
      // forever. Files copied verbatim from public/ keep their sub-path with a
      // STABLE name (e.g. /assets/devices/y70.svg) - those must NOT be immutable
      // or an icon edit is stuck stale for a year. So: immutable only for a direct
      // child of /assets/, never a nested verbatim copy.
      const assetsAt = filePath.indexOf(`${sep}assets${sep}`);
      if (assetsAt !== -1) {
        const rest = filePath.slice(assetsAt + `${sep}assets${sep}`.length);
        if (!rest.includes(sep)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          return;
        }
        // nested copy (assets/devices/*.svg) -> fall through to the maxAge default.
      }
      // sw.js, the SPA shell, and the manifests MUST always be revalidated.
      // sw.js is the one that matters: served with a long max-age (the old blanket
      // 1d) it gets pinned by the browser/CDN, and Safari's SW update check then
      // re-activates a stale/duplicate worker on nearly every load, firing
      // controllerchange -> window.location.reload() in an endless loop. no-cache
      // forces a conditional revalidation against origin every time so the worker
      // the browser holds is always the current one.
      const name = basename(filePath);
      if (name === 'sandbox.html') {
        res.setHeader(
          'Content-Security-Policy',
          "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' blob: 'wasm-unsafe-eval'; worker-src blob:; connect-src blob: data:;",
        );
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'no-store, no-cache, max-age=0, must-revalidate');
        return;
      }
      if (name === 'sw.js' || name === 'index.html' || name.endsWith('.webmanifest')) {
        res.setHeader('Cache-Control', 'no-cache');
      }
      // Everything else (favicon, fonts, device SVGs) keeps the
      // maxAge:'1d' default set above - unchanged from prior behavior.
    },
  }));
  // Express 5 / send v1+ requires an explicit `root` option for sendFile,
  // otherwise absolute paths come back with a NotFoundError even when the
  // file exists. The SPA catchall was returning 404 for every deep link
  // (e.g. /my-computer/devices) without it. The shell must revalidate (see
  // above) so a stale index.html never points at purged asset hashes.
  app.get('/{*path}', (_req, res) => {
    res.set('Cache-Control', 'no-cache');
    res.sendFile('index.html', { root: distDir });
  });

  app.use((_err, req, res, _next) => {
    if (isAssistRepHost(req)) {
      setAssistSecurityHeaders(res, assistRepCspFor(req));
    } else if (isAssistConsoleHost(req)) {
      setAssistSecurityHeaders(res, assistConsoleCspFor(req));
    }
    if (!res.headersSent) {
      res.status(500).type('text/plain').send('Internal Server Error');
    }
  });

  return app;
}

const isDirectRun =
  process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);

if (isDirectRun) {
  const app = createApp();
  app.listen(port, () => console.log(`nexus-web on port ${port}`));
}
