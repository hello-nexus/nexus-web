// GLSL ES 3.00 reserves these for future use and refuses them as names; 3.30 core takes most of
// them as plain identifiers. Same list as nexus-service GlslDialect.EsReservedWords.
export const ES_RESERVED_WORDS = [
  'attribute', 'varying', 'coherent', 'volatile', 'restrict', 'readonly', 'writeonly', 'resource',
  'atomic_uint', 'noperspective', 'patch', 'sample', 'subroutine', 'common', 'partition', 'active',
  'asm', 'class', 'union', 'enum', 'typedef', 'template', 'this', 'goto', 'inline', 'noinline',
  'public', 'static', 'extern', 'external', 'interface', 'long', 'short', 'double', 'half',
  'fixed', 'unsigned', 'superp', 'input', 'output', 'hvec2', 'hvec3', 'hvec4', 'dvec2', 'dvec3',
  'dvec4', 'fvec2', 'fvec3', 'fvec4', 'sampler3DRect', 'filter', 'image1D', 'image2D', 'image3D',
  'imageCube', 'iimage1D', 'iimage2D', 'iimage3D', 'iimageCube', 'uimage1D', 'uimage2D',
  'uimage3D', 'uimageCube', 'image1DArray', 'image2DArray', 'iimage1DArray', 'iimage2DArray',
  'uimage1DArray', 'uimage2DArray', 'image1DShadow', 'image2DShadow', 'image1DArrayShadow',
  'image2DArrayShadow', 'imageBuffer', 'iimageBuffer', 'uimageBuffer', 'sampler1D',
  'sampler1DShadow', 'sampler1DArray', 'sampler1DArrayShadow', 'isampler1D', 'isampler1DArray',
  'usampler1D', 'usampler1DArray', 'sampler2DRect', 'sampler2DRectShadow', 'isampler2DRect',
  'usampler2DRect', 'samplerBuffer', 'isamplerBuffer', 'usamplerBuffer', 'sampler2DMS',
  'isampler2DMS', 'usampler2DMS', 'sampler2DMSArray', 'isampler2DMSArray', 'usampler2DMSArray',
  'sizeof', 'cast', 'namespace', 'using',
] as const;

const VERSION_330 = '#version 330 core';
const RESERVED = new RegExp(`\\b(?:${ES_RESERVED_WORDS.join('|')})\\b`, 'g');

/** A 3.30 core fragment as WebGL2 compiles it. ES-reserved names get the `_es` suffix the service's ES renderer gives them, so effects saved before the save check refused them still preview. */
export function toEs300(source: string): string {
  if (!source.includes(VERSION_330)) return source;
  return source.replace(VERSION_330, '#version 300 es\nprecision highp float;').replace(RESERVED, (w) => `${w}_es`);
}

// Same rules as nexus-service GlslDialect.FixIntLiteralsForEs: skip directives, lines that mention an
// integer type, loop or integer operator, and anything inside brackets.
const INTEGER_TYPED_LINE = /\b(?:int|uint|ivec[234]|uvec[234]|for|while|switch|case|layout|const\s+int)\b|%|<<|>>/;
const INT_LITERAL = /(?<![\w.])(?<![\d.][eE][+-])\d+(?![\w.])/g;

/** Integer literals in float contexts made floats (`pow(x, 2)` becomes `pow(x, 2.0)`), the one retry the service's ES renderer makes for effects written against desktop GLSL. */
export function fixIntLiteralsForEs(source: string): string {
  return source.split('\n').map((line) => {
    const comment = line.indexOf('//');
    const code = comment >= 0 ? line.slice(0, comment) : line;
    if (code.trimStart().startsWith('#') || INTEGER_TYPED_LINE.test(code)) return line;
    const fixed = code.replace(INT_LITERAL, (m, offset: number) => {
      let depth = 0;
      for (let k = 0; k < offset; k++) {
        if (code[k] === '[') depth++;
        else if (code[k] === ']') depth--;
      }
      return depth > 0 ? m : `${m}.0`;
    });
    return comment >= 0 ? fixed + line.slice(comment) : fixed;
  }).join('\n');
}

/** Compiles a 3.30 core fragment for WebGL2 as the service's ES renderer does: as written, then once with integer literals widened. On failure the log is the first attempt's. */
export function compileEsFragment(gl: WebGL2RenderingContext, source: string): { shader: WebGLShader | null; log: string } {
  const attempt = (src: string) => {
    const shader = gl.createShader(gl.FRAGMENT_SHADER)!;
    gl.shaderSource(shader, toEs300(src));
    gl.compileShader(shader);
    if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return { shader, log: '' };
    const log = gl.getShaderInfoLog(shader) ?? '';
    gl.deleteShader(shader);
    return { shader: null, log };
  };
  const first = attempt(source);
  if (first.shader) return first;
  const widened = fixIntLiteralsForEs(source);
  if (widened === source) return first;
  const second = attempt(widened);
  return second.shader ? second : first;
}

/** The first error line of a compiler log, for a message a person can read; warnings are skipped. */
export function firstCompileError(log: string): string {
  const lines = log.split('\n').map((l) => l.trim()).filter((l) => l.length > 0);
  const line = lines.find((l) => l.startsWith('ERROR:')) ?? lines.find((l) => !l.startsWith('WARNING:')) ?? '';
  return line.replace(/^ERROR:\s*/, '');
}
