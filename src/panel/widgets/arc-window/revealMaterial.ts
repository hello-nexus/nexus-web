import { Color, FrontSide, ShaderMaterial, Vector3 } from 'three';
import type { SceneLight } from './windowScene';

// Painted plaster walls with a wooden sill, lit by the evening outside: soft sky from above, warm light thrown
// up from the water, the sun raking along the walls, and darker corners and a darker crease against the display.

const VERT = /* glsl */ `
attribute float aDepth;
attribute float aCorner;
varying vec3 vNormal;
varying vec3 vLocal;
varying vec3 vWorld;
varying float vDepth;
varying float vCorner;
void main() {
  vNormal = normal;
  vLocal = position;
  vDepth = aDepth;
  vCorner = aCorner;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const FRAG = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyColor;
uniform vec3 uBounceColor;
uniform float uDepthIn;
uniform float uRadius;
uniform float uVertical;
varying vec3 vNormal;
varying vec3 vLocal;
varying vec3 vWorld;
varying float vDepth;
varying float vCorner;

float hash31(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vnoise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash31(i), hash31(i + vec3(1, 0, 0)), f.x), mix(hash31(i + vec3(0, 1, 0)), hash31(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash31(i + vec3(0, 0, 1)), hash31(i + vec3(1, 0, 1)), f.x), mix(hash31(i + vec3(0, 1, 1)), hash31(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}

void main() {
  // Nothing may stand between the eye and the display's surface: a fragment outside the display's cylinder (or in
  // front of its plane when it is flat) is dropped, so geometry that strays forward never hides a display pixel.
  if (uRadius > 0.0) {
    float r = uVertical > 0.5 ? length(vec2(vLocal.y, vLocal.z + uRadius)) : length(vec2(vLocal.x, vLocal.z + uRadius));
    if (r > uRadius + 0.002) discard;
  } else if (vLocal.z > 0.002) {
    discard;
  }
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 N = normalize(vNormal);
  // The wall is seen from inside the opening, so its lit side is the one toward the viewer.
  N = faceforward(N, -V, N);

  // Fine plaster: noise sampled in the wall's own inches, so it never stretches, and faded out when a grain is
  // smaller than a pixel so it cannot shimmer as the view moves.
  float px = length(fwidth(vLocal));
  float grain = vnoise3(vLocal * 9.0) * 0.6 + vnoise3(vLocal * 31.0) * 0.4;
  float grainAmt = 0.07 * (1.0 - smoothstep(0.02, 0.07, px));
  float sill = smoothstep(0.55, 0.8, N.y);
  vec3 plaster = vec3(0.74, 0.66, 0.58);
  vec3 wood = vec3(0.34, 0.20, 0.11) * (0.85 + 0.3 * vnoise3(vec3(vLocal.x * 3.0, vLocal.y * 40.0, vLocal.z * 40.0)));
  vec3 albedo = mix(plaster, wood, sill) * (1.0 + (grain - 0.5) * grainAmt * 2.0);

  // Light from the outside gathers toward the outer opening and falls off toward the display.
  float spill = smoothstep(0.0, 1.0, vDepth);
  vec3 ambient = mix(uBounceColor, uSkyColor, N.y * 0.5 + 0.5);
  float wrap = clamp((dot(N, uSunDir) + 0.5) / 1.5, 0.0, 1.0);
  vec3 light = ambient * (0.5 + 0.5 * spill) + uSunColor * wrap * 0.8 * spill * spill;

  // Ambient occlusion: the corners, and the crease where the wall meets the display.
  float ao = 1.0 - 0.6 * exp(-vCorner / 0.45);
  ao *= 0.5 + 0.5 * smoothstep(0.0, 0.35, vDepth * uDepthIn);

  vec3 col = albedo * light * ao;
  // The edge of the opening catches the glow of the sky.
  col += uSkyColor * 0.35 * smoothstep(0.82, 1.0, vDepth) * ao;
  gl_FragColor = vec4(col, 1.0);
}
`;

export function setRevealLight(material: ShaderMaterial, light: SceneLight): void {
  material.uniforms.uSunDir.value.copy(light.sunDir);
  material.uniforms.uSunColor.value.copy(light.sunColor);
  material.uniforms.uSkyColor.value.copy(light.skyColor);
  material.uniforms.uBounceColor.value.copy(light.bounceColor);
}

export function createRevealMaterial(light: SceneLight): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    side: FrontSide,
    uniforms: {
      uSunDir: { value: new Vector3().copy(light.sunDir) },
      uSunColor: { value: new Color().copy(light.sunColor) },
      uSkyColor: { value: new Color().copy(light.skyColor) },
      uBounceColor: { value: new Color().copy(light.bounceColor) },
      uDepthIn: { value: 1 },
      uRadius: { value: 0 },
      uVertical: { value: 0 },
    },
  });
}
