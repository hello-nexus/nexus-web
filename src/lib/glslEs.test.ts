import { describe, expect, it, vi } from 'vitest';
import { compileEsFragment, ES_RESERVED_WORDS, firstCompileError, fixIntLiteralsForEs, toEs300 } from './glslEs';

describe('toEs300', () => {
  it('rewrites the version line and adds a default float precision', () => {
    expect(toEs300('#version 330 core\nout vec4 c;\n')).toBe('#version 300 es\nprecision highp float;\nout vec4 c;\n');
  });

  it('renames an ES-reserved name everywhere it appears, like the service ES renderer', () => {
    const src = '#version 330 core\nvoid main() { vec3 patch = vec3(1.0); vec3 kc = mix(patch, patch, 0.5); }\n';
    expect(toEs300(src)).toContain('vec3 patch_es = vec3(1.0); vec3 kc = mix(patch_es, patch_es, 0.5);');
  });

  it('leaves longer names, uniforms that only contain a reserved word, and ES keywords alone', () => {
    const body = 'uniform float u_sample;\nfloat patches = 1.0; float sampled = u_sample; highp float x = 0.0;\n';
    expect(toEs300(`#version 330 core\n${body}`)).toBe(`#version 300 es\nprecision highp float;\n${body}`);
  });

  it('passes a source without the 3.30 core line through untouched', () => {
    const src = '#version 300 es\nfloat patch = 1.0;\n';
    expect(toEs300(src)).toBe(src);
  });

  it('renames every word on the list', () => {
    for (const w of ES_RESERVED_WORDS) expect(toEs300(`#version 330 core\nfloat ${w} = 1.0;\n`), w).toContain(`float ${w}_es = 1.0;`);
  });
});

describe('fixIntLiteralsForEs', () => {
  it.each([
    ['float k = 1;', 'float k = 1.0;'],
    ['float a = pow(x, 2);', 'float a = pow(x, 2.0);'],
    ['float a = max(v, 0);', 'float a = max(v, 0.0);'],
    ['vec3 c = vec3(1, 0, 0);', 'vec3 c = vec3(1.0, 0.0, 0.0);'],
    ['float h = x * 2 + 3.5e2;', 'float h = x * 2.0 + 3.5e2;'],
  ])('widens %s', (line, expected) => {
    expect(fixIntLiteralsForEs(line)).toBe(expected);
  });

  it.each([
    'for (int i = 0; i < 4; i++) {',
    'int n = 3;',
    'float a = u_arr[2];',
    'int m = k % 2;',
    '#define COUNT 4',
    'uint h = 3u;',
    'float a = 0x10 + 1e3 + 2.0;',
    'float a = x; // pow(x, 2)',
  ])('leaves %s alone', (line) => {
    expect(fixIntLiteralsForEs(line)).toBe(line);
  });
});

describe('compileEsFragment', () => {
  const fakeGl = (accepts: (src: string) => boolean) => {
    const sources: string[] = [];
    const shaders = new Map<object, string>();
    const gl = {
      FRAGMENT_SHADER: 1, COMPILE_STATUS: 2,
      createShader: () => ({}),
      shaderSource: (sh: object, src: string) => { shaders.set(sh, src); sources.push(src); },
      compileShader: () => {},
      getShaderParameter: (sh: object) => accepts(shaders.get(sh)!),
      getShaderInfoLog: (sh: object) => `ERROR: 0:3: '*' : wrong operand types\n${shaders.get(sh)!.length}`,
      deleteShader: vi.fn(),
    };
    return { gl: gl as unknown as WebGL2RenderingContext, sources, deleted: gl.deleteShader };
  };
  const src = '#version 330 core\nuniform float u_time;\nvoid main() { float y = pow(u_time, 2); }\n';

  it('compiles the source as written when it is valid', () => {
    const { gl, sources } = fakeGl(() => true);
    expect(compileEsFragment(gl, src).shader).not.toBeNull();
    expect(sources).toHaveLength(1);
  });

  it('retries with integer literals widened', () => {
    const { gl, sources, deleted } = fakeGl((s) => s.includes('2.0'));
    const res = compileEsFragment(gl, src);
    expect(res.shader).not.toBeNull();
    expect(sources).toHaveLength(2);
    expect(deleted).toHaveBeenCalledTimes(1);
  });

  it('returns the first attempt\'s log when both fail', () => {
    const { gl, sources } = fakeGl(() => false);
    const res = compileEsFragment(gl, src);
    expect(res.shader).toBeNull();
    expect(res.log).toBe(`ERROR: 0:3: '*' : wrong operand types\n${sources[0].length}`);
  });

  it('does not retry when nothing can be widened', () => {
    const { gl, sources } = fakeGl(() => false);
    compileEsFragment(gl, '#version 330 core\nvoid main() { float y = 1.0 * 2.0; }\n');
    expect(sources).toHaveLength(1);
  });
});

describe('firstCompileError', () => {
  it('returns the first non-empty line without the ERROR prefix', () => {
    expect(firstCompileError("\n  ERROR: 0:6: '*' : wrong operand types\nERROR: 1 compilation errors\n")).toBe("0:6: '*' : wrong operand types");
    expect(firstCompileError('')).toBe('');
    expect(firstCompileError("WARNING: 0:2: 'x' : unused\nERROR: 0:6: '*' : wrong operand types\n")).toBe("0:6: '*' : wrong operand types");
  });
});
