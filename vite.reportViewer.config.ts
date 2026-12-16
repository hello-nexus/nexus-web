import { defineConfig, normalizePath, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import hoverGuard from './scripts/hover-guard-postcss'
import { resolve } from 'path'

// The standalone viewer behind "Export report" (src/reportViewer). It builds to one script and one
// stylesheet under dist/report-viewer/, which the app fetches and inlines into every exported file, so the
// file opens anywhere with no network. A second build, run after the app build (it must not empty dist).
//
// The shared chart and tab components import lib/i18n and hooks/useUiSettings. The real i18n module globs all
// locale files and the settings hook drags in the service client; here both resolve to small shims that read
// the strings and unit preferences embedded in the report, so the bundle carries neither.
// Keys are normalized: Vite ids use forward slashes, path.resolve gives backslashes on Windows.
const SHIMS: Record<string, string> = Object.fromEntries(
  [
    ['src/lib/i18n.tsx', 'src/reportViewer/shims/i18n.ts'],
    ['src/hooks/useUiSettings.tsx', 'src/reportViewer/shims/uiSettings.ts'],
    // The tooltip's app rows look icons up on the service; the report has none, so every row keeps its dot.
    ['src/panel/widgets/monitoring/page/ProcessIcon.tsx', 'src/reportViewer/shims/ProcessIcon.tsx'],
  ].map(([from, to]) => [normalizePath(resolve(__dirname, from)), normalizePath(resolve(__dirname, to))]),
)

function viewerShims(): Plugin {
  return {
    name: 'nexus-report-viewer-shims',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (!importer || !source.startsWith('.')) return null
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true })
      return (resolved && SHIMS[normalizePath(resolved.id)]) ?? null
    },
    // A real module that slips past its shim pulls the app's service client in, and the report crashes on app-only globals.
    load(id) {
      if (SHIMS[normalizePath(id)]) this.error(`report viewer shim bypassed: ${id}`)
      return null
    },
  }
}

export default defineConfig({
  plugins: [react(), viewerShims()],
  // The app's public/ files (fonts, icons, service worker) are not part of the viewer.
  publicDir: false,
  css: { postcss: { plugins: [hoverGuard()] } },
  define: {
    __ASSIST_DASHBOARD__: JSON.stringify(false),
    'process.env.NODE_ENV': JSON.stringify('production'),
  },
  build: {
    target: 'es2019',
    outDir: 'dist/report-viewer',
    emptyOutDir: true,
    sourcemap: false,
    cssCodeSplit: false,
    lib: {
      entry: resolve(__dirname, 'src/reportViewer/main.tsx'),
      formats: ['iife'],
      name: 'NexusReportViewer',
      fileName: () => 'viewer.js',
      cssFileName: 'viewer',
    },
  },
})
