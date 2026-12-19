import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import hoverGuard from './scripts/hover-guard-postcss'
import { createHash } from 'crypto'
import { execFileSync } from 'child_process'
import { buildInfoJson, resolveWebCommit } from './scripts/web-build-info'
import { filterServiceLocale, findLeakedRepLocaleKey } from './scripts/service-locale-filter'
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'fs'
import { dirname, resolve, sep } from 'path'

const appVersion = (() => {
  try {
    return 'v' + readFileSync(resolve(__dirname, 'VERSION'), 'utf8').trim();
  } catch {
    return 'v0.0.0';
  }
})()

const isServiceBuild = process.env.BUILD_TARGET === 'service'

// Internal/test builds opt in with DEV_TOOLS=1 to include the firmware
// downgrade / cross-branch flashing UI. Off by default so release bundles
// dead-code-eliminate the brick-capable path; the dev server enables it
// automatically via import.meta.env.DEV at the use site.
const devTools = process.env.DEV_TOOLS === '1'

// Presence of the build credential is the single switch for the cloud surfaces.
// Resolution matches Nexus.Service.csproj's env-then-file order; the csproj also
// accepts -p:NexusClientToken=, which a publish passing it must therefore also
// export here or the halves disagree. Only this boolean reaches the bundle.
const officialBuild = (() => {
  if (process.env.NEXUS_CLIENT_TOKEN) return true;
  const home = process.env.USERPROFILE || process.env.HOME
  if (!home) return false;
  try {
    return readFileSync(resolve(home, '.nexus-build', 'client-token'), 'utf8').trim().length > 0;
  } catch {
    return false;
  }
})()

// Release CI sets WEB_SOURCEMAPS=1 to keep maps for symbolicating error
// reports. They carry paths and mappings but no source text, and leave dist
// so the csproj never copies them into the shipped wwwroot.
const releaseSourcemaps = process.env.WEB_SOURCEMAPS === '1'

function moveSourcemapsOutOfDist(): Plugin {
  const outDir = resolve(__dirname, 'sourcemaps')
  return {
    name: 'nexus-release-sourcemaps',
    apply: 'build',
    buildStart() {
      rmSync(outDir, { recursive: true, force: true })
    },
    // writeBundle, not generateBundle: Vite prepends its preload helper to the
    // entry chunk and fixes the map after user generateBundle hooks run, so an
    // earlier copy is off by a line.
    writeBundle(options, bundle) {
      const distDir = options.dir ?? resolve(__dirname, 'dist')
      for (const fileName of Object.keys(bundle)) {
        if (!fileName.endsWith('.map')) continue
        const from = resolve(distDir, fileName)
        const source = readFileSync(from, 'utf8')
        for (const entry of (JSON.parse(source) as { sources: string[] }).sources) {
          // Only this public repo and its npm dependencies may appear in a map.
          if (!resolve(dirname(from), entry).startsWith(__dirname + sep)) {
            this.error(`sourcemap source outside nexus-web: ${entry}`)
          }
        }
        const target = resolve(outDir, fileName)
        mkdirSync(dirname(target), { recursive: true })
        writeFileSync(target, source)
        rmSync(from)
      }
    },
  }
}

function parseExactHttpsOrigin(raw: string | undefined): string | null {
  const trimmed = (raw ?? '').trim()
  if (!trimmed) return null
  try {
    const u = new URL(trimmed)
    if (u.protocol !== 'https:' || !u.hostname || u.username || u.password) return null
    return u.origin
  } catch {
    return null
  }
}

// https, or http only on an explicit localhost host (matches server.js and the rep page).
function parseFrameOrigin(raw: string | undefined): string | null {
  try {
    const u = new URL((raw ?? '').trim())
    if (!u.hostname || u.username || u.password) return null
    const local = u.hostname === 'localhost' || u.hostname.endsWith('.localhost')
    return u.protocol === 'https:' || (u.protocol === 'http:' && local) ? u.origin : null
  } catch {
    return null
  }
}

function parseExactWssOrigins(raw: string | undefined): string[] {
  const items = (raw ?? 'wss://relay-assist.hellonexus.com')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  const out: string[] = []
  for (const item of items) {
    try {
      const u = new URL(item)
      const host = u.hostname.toLowerCase()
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
        continue
      }
      const origin = `wss://${host}${u.port ? `:${u.port}` : ''}`
      if (!out.includes(origin)) out.push(origin)
    } catch {
      // Ignore malformed origin entries.
    }
  }
  return out
}

function assistSriAndManifestPlugin(): Plugin {
  const apiOrigin = parseExactHttpsOrigin(process.env.VITE_API_URL) ?? 'https://api.hellonexus.com'
  const relayOrigins = parseExactWssOrigins(process.env.VITE_ASSIST_RELAY_ORIGINS)
  const consoleFrameOrigin = parseFrameOrigin(process.env.VITE_ASSIST_CONSOLE_ORIGIN)

  return {
    name: 'nexus-assist-sri-and-manifest',
    apply: 'build',
    transformIndexHtml(html, ctx) {
      const normalizedPath = ctx.filename.replace(/\\/g, '/')
      if (normalizedPath.endsWith('src/assist/rep/index.html')) {
        const connectSources = ["'self'", apiOrigin]
        const withConnect = html.replace(
          /connect-src\s+[^;]+;/,
          `connect-src ${connectSources.join(' ')};`,
        )
        return consoleFrameOrigin
          ? withConnect.replace(/frame-src\s+[^;]+;/, `frame-src ${consoleFrameOrigin};`)
          : withConnect
      }
      if (!normalizedPath.endsWith('src/assist/console/index.html')) {
        return html
      }
      const connectSources = ["'self'", apiOrigin]
      for (const ro of relayOrigins) {
        if (!connectSources.includes(ro)) connectSources.push(ro)
      }
      return html.replace(
        /connect-src\s+[^;]+;/,
        `connect-src ${connectSources.join(' ')};`,
      )
    },
    writeBundle(options, bundle) {
      const distDir = options.dir ?? resolve(__dirname, 'dist')
      const entries = [
        { key: 'rep', relHtml: 'src/assist/rep/index.html' },
        { key: 'console', relHtml: 'src/assist/console/index.html' },
      ] as const

      const manifest: {
        rep: string[]
        console: string[]
        apiOrigin: string
        relayOrigins: string[]
      } = {
        rep: [],
        console: [],
        apiOrigin,
        relayOrigins,
      }

      const collectTransitiveAssets = (initialFiles: string[]): string[] => {
        const assetSet = new Set<string>()
        const visitedChunks = new Set<string>()
        const queue: string[] = []

        const addFile = (file: string) => {
          const normalized = file.startsWith('/') ? file : `/${file}`
          if (normalized.startsWith('/assets/')) {
            assetSet.add(normalized)
          }
          const bundleKey = normalized.slice(1)
          if (!visitedChunks.has(bundleKey) && bundle[bundleKey]?.type === 'chunk') {
            visitedChunks.add(bundleKey)
            queue.push(bundleKey)
          }
        }

        for (const f of initialFiles) addFile(f)

        while (queue.length > 0) {
          const key = queue.shift()!
          const item = bundle[key]
          if (!item || item.type !== 'chunk') continue
          for (const imp of item.imports) addFile(imp)
          for (const dyn of item.dynamicImports) addFile(dyn)
          const meta = (
            item as unknown as {
              viteMetadata?: { importedCss?: Set<string>; importedAssets?: Set<string> }
            }
          ).viteMetadata
          if (meta?.importedCss) {
            for (const css of meta.importedCss) addFile(css)
          }
          if (meta?.importedAssets) {
            for (const asset of meta.importedAssets) addFile(asset)
          }
        }

        return Array.from(assetSet).sort()
      }

      for (const entry of entries) {
        const htmlPath = resolve(distDir, entry.relHtml)
        if (!existsSync(htmlPath)) continue
        let html = readFileSync(htmlPath, 'utf8')
        const referenced: string[] = []

        const injectIntegrity = (tag: string, attrName: 'src' | 'href'): string => {
          const match = tag.match(new RegExp(`${attrName}="(\\/assets\\/[^"]+)"`))
          if (!match) return tag
          const assetUrl = match[1]
          referenced.push(assetUrl)
          const assetFile = resolve(distDir, assetUrl.slice(1))
          if (!existsSync(assetFile)) {
            this.error(`Assist SRI asset not found: ${assetUrl}`)
          }
          const digest = createHash('sha384').update(readFileSync(assetFile)).digest('base64')
          const integrityAttr = `integrity="sha384-${digest}"`
          let updated = tag
          if (/\bintegrity="/.test(updated)) {
            updated = updated.replace(/\bintegrity="[^"]*"/, integrityAttr)
          } else {
            updated = updated.replace(/(\s*\/?>)$/, ` ${integrityAttr}$1`)
          }
          if (!/\bcrossorigin\b/.test(updated)) {
            updated = updated.replace(/(\s*\/?>)$/, ' crossorigin="anonymous"$1')
          }
          return updated
        }

        html = html.replace(/<script\b[^>]*\bsrc="\/assets\/[^"]+"[^>]*>/g, (tag) =>
          injectIntegrity(tag, 'src'),
        )
        html = html.replace(/<link\b[^>]*\bhref="\/assets\/[^"]+"[^>]*>/g, (tag) =>
          injectIntegrity(tag, 'href'),
        )

        writeFileSync(htmlPath, html, 'utf8')
        manifest[entry.key] = collectTransitiveAssets(referenced)
      }

      writeFileSync(
        resolve(distDir, 'assist-asset-manifest.json'),
        JSON.stringify(manifest, null, 2) + '\n',
        'utf8',
      )
    },
  }
}

// Writes build-info.json into the web root with this build's git commit.
function webBuildInfoPlugin(): Plugin {
  return {
    name: 'nexus-web-build-info',
    apply: 'build',
    generateBundle() {
      const commit = resolveWebCommit({
        env: process.env.NEXUS_WEB_COMMIT,
        git: (args) => {
          try {
            return execFileSync('git', args, { cwd: __dirname, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
          } catch {
            return null
          }
        },
        samePath: (a, b) => {
          try {
            return realpathSync(a) === realpathSync(b)
          } catch {
            return false
          }
        },
        dir: __dirname,
      })
      if (!commit) {
        this.warn('build-info.json not written: set NEXUS_WEB_COMMIT or build from the nexus-web git checkout. Remote Assist stays unavailable for this bundle.')
        return
      }
      this.emitFile({ type: 'asset', fileName: 'build-info.json', source: buildInfoJson(commit) })
    },
  }
}

// Drops rep-only locale keys from src/locales/*.json when building the bundled
// service SPA so those strings never ship in wwwroot while staying intact for
// the hosted rep site and console builds.
function serviceLocaleFilterPlugin(): Plugin {
  const localesRoot = resolve(__dirname, 'src/locales').replace(/\\/g, '/') + '/'
  return {
    name: 'nexus-service-locale-filter',
    enforce: 'pre',
    apply: 'build',
    load(id) {
      const normalized = id.split('?')[0].replace(/\\/g, '/')
      if (!normalized.startsWith(localesRoot) || !normalized.endsWith('.json')) return null
      const parsed = JSON.parse(readFileSync(normalized, 'utf8')) as Record<string, string>
      return JSON.stringify(filterServiceLocale(parsed, { devTools }))
    },
    generateBundle(_options, bundle) {
      for (const item of Object.values(bundle)) {
        if (item.type !== 'chunk') continue
        const leaked = findLeakedRepLocaleKey(item.code)
        if (leaked) {
          this.error(`Rep-only locale key (${leaked}*) leaked into service chunk ${item.fileName}`)
        }
      }
    },
  }
}

// rrweb pre-bundles rrweb-snapshot and rrdom, each embedding a full CJS
// copy of PostCSS followed by bare top-level property reads that look
// side-effectful to Rolldown. Copy 2 (rrdom) is never referenced anywhere;
// copy 1 (rrweb-snapshot) is only used by replay-only adaptCssForReplay().
// Removing those bare no-op reads and marking the lazy CJS factories pure lets
// Rolldown drop both copies from the record-only service bundle (and dead copy
// 2 from standalone builds) without touching node_modules or breaking Replayer.
function rrwebTreeshakePostcssPlugin(): Plugin {
  const barePostcssRead = /^[ \t]*import_postcss(?:\$\d+)?\.default(?:\.\w+)?;[ \t]*$/gm
  const postcssInit = /^(var import_postcss(?:\$\d+)? = \/\* @__PURE__ \*\/ __toESM(?:\$\d+)?\()(\(\/\* @__PURE__ \*\/ __commonJSMin(?:\$\d+)?\()/gm
  const postcssDefaultRead = /^var postcss_default = import_postcss\$1\.default;$/gm
  const isRrwebModule = (id: string) =>
    id.split('?')[0].replace(/\\/g, '/').endsWith('/node_modules/rrweb/dist/rrweb.js')
  let sawRrweb = false
  return {
    name: 'nexus-rrweb-treeshake-postcss',
    apply: 'build',
    transform(code, id) {
      if (!isRrwebModule(id)) return null
      sawRrweb = true
      let next = code.replace(barePostcssRead, '')
      // Annotate the CJS wrapper call `((__commonJSMin(...))())` as pure so
      // Rolldown can eliminate the unreferenced PostCSS factory cleanly.
      next = next.replace(postcssInit, '$1/* @__PURE__ */ $2')
      // Inline the default getter at its single call site inside adaptCssForReplay
      // so the top-level property read does not retain import_postcss$1 when
      // adaptCssForReplay itself is tree-shaken.
      if (postcssDefaultRead.test(next)) {
        next = next.replace(postcssDefaultRead, '')
        next = next.replace(/\bpostcss_default\b/g, 'import_postcss$1.default')
      }
      return { code: next, map: null }
    },
    generateBundle(_options, bundle) {
      if (!isServiceBuild) return
      const hasRrweb = (item: { moduleIds: string[] }) =>
        item.moduleIds.some((id) => id.split('?')[0].replace(/\\/g, '/').includes('/node_modules/rrweb/'))
      let checked = 0
      for (const item of Object.values(bundle)) {
        if (item.type !== 'chunk') continue
        if (!hasRrweb(item)) continue
        if (!sawRrweb) {
          this.error('rrweb is in the service bundle but the PostCSS tree-shake transform never ran; its entry file may have moved')
        }
        checked++
        if (item.code.includes('CssSyntaxError') || item.code.includes('LazyResult')) {
          this.error(`Dead PostCSS code survived in service chunk ${item.fileName}`)
        }
      }
      if (sawRrweb && checked === 0) {
        this.error('PostCSS leftover guard found no chunk containing rrweb; the guard cannot verify the bundle')
      }
    },
  }
}

export default defineConfig({
  plugins: [
    react(),
    webBuildInfoPlugin(),
    rrwebTreeshakePostcssPlugin(),
    ...(isServiceBuild ? [serviceLocaleFilterPlugin()] : []),
    ...(!isServiceBuild ? [assistSriAndManifestPlugin()] : []),
    ...(releaseSourcemaps ? [moveSourcemapsOutOfDist()] : []),
  ],
  // Runs after the sass preprocessor, so it sees resolved selectors rather
  // than the `&:hover` most of them are authored as. Pairs with
  // src/lib/hoverGuard.ts.
  css: { postcss: { plugins: [hoverGuard()] } },
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
    __SERVICE_BUILD__: JSON.stringify(isServiceBuild),
    __DEV_TOOLS__: JSON.stringify(devTools),
    __OFFICIAL_BUILD__: JSON.stringify(officialBuild),
  },
  // The HYTE Q60 ships Android System WebView v83 (Chromium 83, June 2020).
  // Vite's default `modules` target uses class field declarations and other
  // ES2022 features that v83's V8 doesn't parse, leaving the panel blank on
  // the kiosk. Lowering to ES2019 covers Chromium 73+ and keeps the bundle
  // small. Y70 / desktop / phone all run modern Chromium/Edge, so they're
  // unaffected.
  build: {
    // `cssTarget` inherits this. It MUST keep a Safari/iOS target: no source
    // hand-writes `-webkit-backdrop-filter` (doing so makes lightningcss drop
    // the unprefixed property and kills the effect on Blink), so this target is
    // the only thing emitting the prefix iOS WKWebView needs. Setting
    // cssTarget:'esnext' or cssMinify:'esbuild' silently unfrosts iOS.
    target: 'es2019',
    // The marketing site (site/index.html, served at hellonexus.com's root by
    // server.js host routing) is a second entry in the standalone build only.
    // The service build must emit the SPA alone: the csproj BuildWebForService
    // target copies dist/** verbatim into the shipped app's wwwroot, and
    // marketing content must never ride along.
    sourcemap: releaseSourcemaps ? 'hidden' : false,
    rollupOptions: {
      output: { sourcemapExcludeSources: true },
      input: isServiceBuild
        ? resolve(__dirname, 'index.html')
        : {
            app: resolve(__dirname, 'index.html'),
            site: resolve(__dirname, 'site/index.html'),
            assistRep: resolve(__dirname, 'src/assist/rep/index.html'),
            assistConsole: resolve(__dirname, 'src/assist/console/index.html'),
          },
    },
  },
})
