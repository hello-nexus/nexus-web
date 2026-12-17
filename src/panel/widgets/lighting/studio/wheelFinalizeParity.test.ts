// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WHEEL_FINALIZE } from './studioCompiler';

// Wingman's code effects get this function from the service's header. It must stay the Studio's own text, so the
// service keeps a copy line for line. The service repo is a sibling checkout: NEXUS_SERVICE_DIR names it (a worktree
// included); without one the check is skipped.
const serviceDir = process.env.NEXUS_SERVICE_DIR ?? join(process.cwd(), '..', 'nexus-service');
const toolPath = join(serviceDir, 'src', 'Mcp', 'Tools', 'CreateLightingEffectTool.cs');

describe('Wingman header finalize', () => {
  it.skipIf(!existsSync(toolPath))('matches the Studio compiler wheel finalize', () => {
    const source = readFileSync(toolPath, 'utf8');
    const block = /internal const string WheelFinalize =([\s\S]*?);\n/.exec(source)?.[1] ?? '';
    const literals = [...block.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(m => m[1].replace(/\\n/g, '\n').replace(/\\"/g, '"'));
    expect(literals.join('')).toBe(`${WHEEL_FINALIZE}\n`);
  });
});
