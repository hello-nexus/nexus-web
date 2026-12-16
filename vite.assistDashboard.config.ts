import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import hoverGuard from './scripts/hover-guard-postcss'
import { readFileSync, writeFileSync } from 'fs'
import { resolve } from 'path'

const appVersion = (() => {
  try {
    return 'v' + readFileSync(resolve(__dirname, 'VERSION'), 'utf8').trim()
  } catch {
    return 'v0.0.0'
  }
})()

const devTools = process.env.DEV_TOOLS === '1'

const officialBuild = (() => {
  if (process.env.NEXUS_CLIENT_TOKEN) return true
  const home = process.env.USERPROFILE || process.env.HOME
  if (!home) return false
  try {
    return readFileSync(resolve(home, '.nexus-build', 'client-token'), 'utf8').trim().length > 0
  } catch {
    return false
  }
})()

function assistDashboardManifestPlugin(): Plugin {
  return {
    name: 'nexus-assist-dashboard-manifest',
    apply: 'build',
    writeBundle(options, bundle) {
      const outDir = options.dir ?? resolve(__dirname, 'dist/assist-dashboard')
      const bundleFiles = Object.keys(bundle)
        .filter((f) => !f.endsWith('.map'))
        .map((f) => `/assist-dashboard/${f}`)
      const entry =
        bundleFiles.find((f) => f === '/assist-dashboard/assist-dashboard.js') ??
        bundleFiles.find((f) => f.endsWith('.js')) ??
        '/assist-dashboard/assist-dashboard.js'
      const css =
        bundleFiles.find((f) => f.endsWith('.css')) ??
        '/assist-dashboard/assist-dashboard.css'
      const files = Array.from(new Set([...bundleFiles, '/assist-dashboard/manifest.json'])).sort()
      writeFileSync(
        resolve(outDir, 'manifest.json'),
        JSON.stringify({ entry, css, files }, null, 2) + '\n',
        'utf8',
      )
    },
  }
}

export default defineConfig({
  plugins: [react(), assistDashboardManifestPlugin()],
  publicDir: false,
  css: { postcss: { plugins: [hoverGuard()] } },
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
    __SERVICE_BUILD__: JSON.stringify(false),
    __DEV_TOOLS__: JSON.stringify(devTools),
    __OFFICIAL_BUILD__: JSON.stringify(officialBuild),
    __ASSIST_DASHBOARD__: JSON.stringify(true),
    __ASSIST_BUILD__: JSON.stringify(true),
    'process.env.NODE_ENV': JSON.stringify('production'),
  },
  build: {
    target: 'es2019',
    outDir: 'dist/assist-dashboard',
    emptyOutDir: true,
    sourcemap: false,
    cssCodeSplit: false,
    lib: {
      entry: resolve(__dirname, 'src/assist/dashboard/entry.tsx'),
      formats: ['es'],
      fileName: () => 'assist-dashboard.js',
      cssFileName: 'assist-dashboard',
    },
    rollupOptions: {
      output: {
        // Keep code-split lazy page chunks under /assist-dashboard/ so server.js
        // can strictly allowlist them on the console host.
        chunkFileNames: 'chunks/[name]-[hash].js',
        assetFileNames: (assetInfo) => {
          const names = assetInfo.names ?? [];
          if (names.some((n) => n.endsWith('.css'))) {
            return 'assist-dashboard.css';
          }
          return 'assets/[name]-[hash][extname]';
        },
      },
    },
  },
})
