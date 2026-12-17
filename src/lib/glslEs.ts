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
