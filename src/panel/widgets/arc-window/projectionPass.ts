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
uniform vec3 uEyeBlur;
uniform vec2 uSize;
uniform float uCurve;
uniform float uVertical;
uniform vec4 uBounds;
uniform float uExposure;
uniform float uFilmic;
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

void main() {
  vec2 c = vUv - 0.5;
  float along = mix(c.x, c.y, uVertical);
  float len = mix(uSize.x, uSize.y, uVertical);
  vec3 pt;
  if (abs(uCurve) < 1e-4) {
    pt = vec3(c * uSize, 0.0);
  } else {
    float radius = len / uCurve;
    float phi = along * uCurve;
    float lateral = radius * sin(phi);
    float depth = radius * (cos(phi) - 1.0);
    pt = mix(vec3(lateral, c.y * uSize.y, depth), vec3(c.x * uSize.x, lateral, depth), uVertical);
  }
  // A short smear along the eye's own motion, so the steps of a slow display read as movement.
  vec2 a = imageCoord(pt, uEye);
  vec2 b = imageCoord(pt, uEyeBlur);
  vec3 hdr = vec3(0.0);
  for (int i = 0; i < 6; i++) hdr += texture2D(uEyeImage, mix(a, b, (float(i) + 0.5) / 6.0)).rgb;
  hdr /= 6.0;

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
  setUniforms(eye: Vector3, blurEye: Vector3, size: Vector2, curveRad: number, vertical: boolean, bounds: Vector4): void;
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
      uEyeBlur: { value: new Vector3() },
      uSize: { value: new Vector2(1, 1) },
      uCurve: { value: 0 },
      uVertical: { value: 1 },
      uBounds: { value: new Vector4(-1, 1, -1, 1) },
      uExposure: { value: 0.72 },
      uFilmic: { value: 1 },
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
    setUniforms(eye, blurEye, size, curveRad, vertical, bounds) {
      material.uniforms.uEye.value.copy(eye);
      material.uniforms.uEyeBlur.value.copy(blurEye);
      material.uniforms.uSize.value.copy(size);
      material.uniforms.uCurve.value = curveRad;
      material.uniforms.uVertical.value = vertical ? 1 : 0;
      material.uniforms.uBounds.value.copy(bounds);
    },
    dispose() { geometry.dispose(); material.dispose(); },
  };
}
