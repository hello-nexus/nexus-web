import { BackSide, Color, LinearMipmapLinearFilter, Mesh, ShaderMaterial, SphereGeometry, SRGBColorSpace, TextureLoader, Vector3, type Scene, type Texture } from 'three';
import type { SceneLight, WindowScene } from '../windowScene';

// A photographic backdrop: an equirectangular panorama sampled by view direction, so it stays perspective-correct
// from any eye position. The pictures are CC0 panoramas from Poly Haven (polyhaven.com), downscaled to 4096 px.

export interface PanoramaSpec {
  /** Resolves to the picture's URL; loaded on demand so a build without dev tools carries no panorama. */
  url: () => Promise<string>;
  /** Degrees added to the view's longitude, to turn the best part of the picture toward the display. */
  yawDeg: number;
  light: SceneLight;
}

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
  gl_Position = p.xyww;
}
`;

const FRAG = /* glsl */ `
uniform sampler2D uPano;
uniform float uYaw;
uniform float uReady;
uniform vec3 uFallbackTop;
uniform vec3 uFallbackBottom;
varying vec3 vDir;
const float TAU = 6.28318530718;
void main() {
  vec3 d = normalize(vDir);
  float lon = atan(d.x, -d.z) + uYaw;
  float u = lon / TAU + 0.5;
  float v = asin(clamp(d.y, -1.0, 1.0)) / 3.14159265 + 0.5;
  // The longitude wraps, which would make the mip level jump at the seam: take the gradient from whichever of
  // the two parametrizations is continuous here.
  float u2 = fract(u + 0.5) - 0.5;
  vec2 dx = dFdx(vec2(u, v)), dy = dFdy(vec2(u, v));
  vec2 dx2 = dFdx(vec2(u2, v)), dy2 = dFdy(vec2(u2, v));
  bool second = fwidth(u2) < fwidth(u);
  vec3 photo = textureGrad(uPano, vec2(fract(u), v), second ? dx2 : dx, second ? dy2 : dy).rgb;
  vec3 fallback = mix(uFallbackBottom, uFallbackTop, smoothstep(-0.2, 0.4, d.y));
  gl_FragColor = vec4(mix(fallback, photo, uReady), 1.0);
}
`;

export function createPanoramaScene(spec: PanoramaSpec): WindowScene {
  const uniforms = {
    uPano: { value: null as Texture | null },
    uYaw: { value: (spec.yawDeg * Math.PI) / 180 },
    uReady: { value: 0 },
    uFallbackTop: { value: new Color(spec.light.skyColor) },
    uFallbackBottom: { value: new Color(spec.light.bounceColor) },
  };
  const dome = new Mesh(
    new SphereGeometry(1, 48, 24),
    new ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, side: BackSide, depthWrite: false }),
  );
  dome.frustumCulled = false;
  dome.renderOrder = -1;
  let texture: Texture | null = null;
  let loadedAt = -1;
  let disposed = false;
  let lastTime = 0;

  return {
    look: { exposure: 1, filmic: false },
    light: spec.light,
    build(scene: Scene) {
      scene.add(dome);
      void spec.url().then(url => {
        if (disposed) return;
        new TextureLoader().load(url, tex => {
          if (disposed) { tex.dispose(); return; }
          tex.colorSpace = SRGBColorSpace;
          tex.generateMipmaps = true;
          tex.minFilter = LinearMipmapLinearFilter;
          tex.anisotropy = 8;
          texture = tex;
          uniforms.uPano.value = tex;
          loadedAt = lastTime;
        });
      });
    },
    update(timeSec: number) {
      lastTime = timeSec;
      // The photo fades in over the plain gradient once it has loaded.
      uniforms.uReady.value = loadedAt < 0 ? 0 : Math.min(1, (timeSec - loadedAt) / 1.2);
    },
    dispose() {
      disposed = true;
      dome.geometry.dispose();
      (dome.material as ShaderMaterial).dispose();
      texture?.dispose();
      dome.removeFromParent();
    },
  };
}

const deg = (d: number) => (d * Math.PI) / 180;

/** Unit vector toward a point at the given longitude and latitude, degrees, with longitude 0 straight ahead. */
export function directionAt(lonDeg: number, latDeg: number): Vector3 {
  return new Vector3(Math.sin(deg(lonDeg)) * Math.cos(deg(latDeg)), Math.sin(deg(latDeg)), -Math.cos(deg(lonDeg)) * Math.cos(deg(latDeg)));
}
