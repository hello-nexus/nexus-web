// Walks value imports (static and dynamic) between this repo's source files, for tests that pin what a
// surface may pull in. Type imports are skipped: they are erased and ship nothing.
const sources = import.meta.glob(['../**/*.ts', '../**/*.tsx', '!../**/*.test.*'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

const IMPORT = /(?:import|export)\s+(type\s+)?[^'"]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|import\s+['"]([^'"]+)['"]/g;
const SUFFIXES = ['', '.ts', '.tsx', '/index.ts', '/index.tsx'];

function resolveFrom(file: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null;
  const parts = file.split('/').slice(0, -1);
  for (const part of spec.split('/')) {
    if (part === '.') continue;
    if (part === '..' && parts.length > 0 && parts[parts.length - 1] !== '..') parts.pop();
    else parts.push(part);
  }
  const base = parts.join('/');
  return SUFFIXES.map(s => base + s).find(candidate => candidate in sources) ?? null;
}

/** Every source file reachable from `entry`, a path under src/ such as `app/PanelEntrypoint.tsx`; paths come back the same way. */
export function reachableFrom(entry: string): string[] {
  const start = `../${entry}`;
  if (!(start in sources)) throw new Error(`no such source file: ${entry}`);
  const seen = new Set<string>();
  const queue = [start];
  while (queue.length > 0) {
    const file = queue.pop() as string;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const m of sources[file].matchAll(IMPORT)) {
      if (m[1]) continue;
      const next = resolveFrom(file, m[2] ?? m[3] ?? m[4]);
      if (next) queue.push(next);
    }
  }
  return [...seen].map(file => file.slice('../'.length));
}
