import type { SceneLook } from './windowScene';
import { Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2, Vector3, Vector4, type Texture } from 'three';

// The full-screen pass that turns the eye camera's picture into the curved window. Per display pixel it finds
// the point on the cylinder, takes the ray from the eye through it and samples the eye image there; the same
// math as cylinderPoint and eyeImageCoord in curvedWindow.ts.

const VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const FRAG = /* glsl */ `
uniform sampler2D uEyeImage;
uniform vec3 uEye;
uniform vec2 uSize;
uniform float uCurve;
uniform float uVertical;
uniform vec4 uBounds;
uniform float uExposure;
uniform float uFilmic;
uniform vec3 uTrim;
uniform vec2 uPixels;
varying vec2 vUv;

vec3 acesFilm(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

float hash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }

// Where a display point lands in the eye image, for an eye at e.
vec2 imageCoord(vec3 pt, vec3 e) {
  float back = e.z - pt.z;
  vec2 tang = (pt.xy - e.xy) / back;
  return (tang - uBounds.xz) / (uBounds.yw - uBounds.xz);
}

// The display point behind a pixel, c in [-0.5, 0.5] on each axis.
vec3 surfacePoint(vec2 c) {
  float along = mix(c.x, c.y, uVertical);
  float len = mix(uSize.x, uSize.y, uVertical);
  if (abs(uCurve) < 1e-4) return vec3(c * uSize, 0.0);
  float radius = len / uCurve;
  float phi = along * uCurve;
  float lateral = radius * sin(phi);
  float depth = radius * (cos(phi) - 1.0);
  return mix(vec3(lateral, c.y * uSize.y, depth), vec3(c.x * uSize.x, lateral, depth), uVertical);
}

void main() {
  vec2 c = vUv - 0.5;
  // The eye image is a texture, and at a steep eye one of its texels covers several display pixels, so a border pixel
  // sampled on the edge of the frame's front face can read the texel across it, the room just outside. The outermost
  // pixels read from a little further in, by the width of a texel, so the frame always meets the border.
  float footprint = length(fwidth(imageCoord(surfacePoint(c), uEye)) * uPixels);
  float inset = 1.5 + clamp(1.0 / max(footprint, 0.1) - 1.0, 0.0, 8.0);
  vec2 edge = 0.5 - inset / uPixels;
  c = clamp(c, -edge, edge);
  vec3 pt = surfacePoint(c);
  vec3 hdr = texture2D(uEyeImage, imageCoord(pt, uEye)).rgb;

  // A display pixel the eye cannot see the front of (the bulge turns the far part of the display away from it), or whose
  // ray, once through the surface, would leave through the surface again, has no room behind it: it shows the frame's
  // trim, never what lies outside the frame.
  if (abs(uCurve) > 1e-4) {
    float radius = mix(uSize.x, uSize.y, uVertical) / uCurve;
    vec3 d = normalize(pt - uEye);
    float a = mix(pt.x, pt.y, uVertical);
    float phi = atan(a, pt.z + radius);
    vec3 outward = mix(vec3(sin(phi), 0.0, cos(phi)), vec3(0.0, sin(phi), cos(phi)), uVertical);
    float facing = dot(outward, -d);
    float hide = 1.0 - smoothstep(0.0, 0.06, facing);
    vec2 q = vec2(mix(d.x, d.y, uVertical), d.z);
    float s2 = -2.0 * (a * q.x + (pt.z + radius) * q.y) / dot(q, q);
    if (s2 > 0.0) {
      float a2 = a + q.x * s2;
      float z2 = pt.z + d.z * s2;
      float b2 = mix(pt.y + d.y * s2, pt.x + d.x * s2, uVertical);
      float halfB = mix(uSize.y, uSize.x, uVertical) * 0.5;
      float phi2 = atan(a2, z2 + radius);
      float inCap = step(abs(phi2), uCurve * 0.5) * step(abs(b2), halfB);
      hide = max(hide, inCap * smoothstep(0.0, 0.03, s2));
    }
    // The trim has a grain along its length and a soft light across it, so a hidden stretch reads as wood, not a fill.
    float grain = 0.85 + 0.3 * fract(sin(dot(floor(vec2(a * 7.0, mix(pt.y, pt.x, uVertical) * 90.0)), vec2(12.9898, 78.233))) * 43758.5453);
    float across = 0.8 + 0.4 * smoothstep(-1.0, 1.0, sin(a * 1.3 + 0.6));
    hdr = mix(hdr, uTrim * grain * across, hide);
  }

  // Filmic tone map, a touch of lift in the shadows, then the display's gamma.
  vec3 col = mix(clamp(hdr * uExposure, 0.0, 1.0), acesFilm(hdr * uExposure), uFilmic);
  col = pow(col, vec3(1.0 / 2.2));
  col = mix(vec3(dot(col, vec3(0.299, 0.587, 0.114))), col, 1.06);
  // A fixed dither keeps the slow sky gradient from banding on the display and cannot flicker.
  col += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}
`;

export interface ProjectionPass {
  scene: Scene;
  camera: OrthographicCamera;
  setImage(texture: Texture): void;
  setLook(look: SceneLook): void;
  setUniforms(eye: Vector3, size: Vector2, curveRad: number, vertical: boolean, bounds: Vector4, pixels: Vector2): void;
  dispose(): void;
}

export function createProjectionPass(): ProjectionPass {
  const material = new ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uEyeImage: { value: null },
      uEye: { value: new Vector3() },
      uSize: { value: new Vector2(1, 1) },
      uCurve: { value: 0 },
      uVertical: { value: 1 },
      uBounds: { value: new Vector4(-1, 1, -1, 1) },
      uExposure: { value: 0.72 },
      uFilmic: { value: 1 },
      uTrim: { value: new Vector3(0.1, 0.055, 0.028) },
      uPixels: { value: new Vector2(1120, 540) },
    },
  });
  const geometry = new PlaneGeometry(2, 2);
  const scene = new Scene();
  scene.add(new Mesh(geometry, material));
  return {
    scene,
    camera: new OrthographicCamera(-1, 1, 1, -1, 0, 1),
    setImage(texture) { material.uniforms.uEyeImage.value = texture; },
    setLook(look) {
      material.uniforms.uExposure.value = look.exposure;
      material.uniforms.uFilmic.value = look.filmic ? 1 : 0;
    },
    setUniforms(eye, size, curveRad, vertical, bounds, pixels) {
      material.uniforms.uPixels.value.copy(pixels);
      material.uniforms.uEye.value.copy(eye);
      material.uniforms.uSize.value.copy(size);
      material.uniforms.uCurve.value = curveRad;
      material.uniforms.uVertical.value = vertical ? 1 : 0;
      material.uniforms.uBounds.value.copy(bounds);
    },
    dispose() { geometry.dispose(); material.dispose(); },
  };
}
