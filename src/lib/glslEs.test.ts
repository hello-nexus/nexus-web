import { describe, expect, it } from 'vitest';
import { ES_RESERVED_WORDS, toEs300 } from './glslEs';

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
