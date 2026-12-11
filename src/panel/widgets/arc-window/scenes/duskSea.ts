import {
  BackSide, Color, DoubleSide, Mesh, PlaneGeometry, ShaderMaterial, SphereGeometry, Vector3, type Object3D,
} from 'three';
import type { WindowScene } from '../windowScene';

// A calm sea at golden hour with a distant lit shore. Everything is analytic in the view direction, so the
// picture has no texture, no aliasing from geometry edges and no cost that grows with detail.

const SKY_CHUNK = /* glsl */ `
uniform float uTime;

const vec3 SUN_DIR = vec3(-0.0450, 0.0300, -0.9985);

float hash11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash21(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }

float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y);
}

float fbm(vec2 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + 17.0; a *= 0.5; }
  return s;
}

// Distant shore: towers and blocks along the horizon, windows lit warm. \`aa\` is the angle one pixel spans.
vec4 shore(vec3 dir, float aa) {
  float az = atan(dir.x, -dir.z);
  float tanEl = dir.y / max(length(dir.xz), 1e-4);
  float cell = az / 0.06;
  float id = floor(cell);
  float fx = fract(cell);
  float r = hash11(id * 1.37);
  float r2 = hash11(id * 7.71 + 3.0);
  float tall = step(0.9, r2);
  float h = 0.004 + 0.016 * r * r + tall * (0.016 + 0.02 * r);
  // The edge of a block, softened to a pixel so it never crawls.
  float soft = clamp(aa, 1e-4, 0.004);
  float inside = smoothstep(-soft, soft, h - tanEl);
  // Windows: a grid that fades to its average when a cell is smaller than a pixel.
  vec2 wc = vec2(fx * 6.0, tanEl / 0.0021);
  vec2 wf = fract(wc);
  float cellPx = 0.0021 / max(soft, 1e-5);
  float lit = step(0.55, hash21(floor(wc) + id * 13.0));
  float dot_ = smoothstep(0.15, 0.3, wf.x) * (1.0 - smoothstep(0.7, 0.85, wf.x)) * smoothstep(0.2, 0.35, wf.y) * (1.0 - smoothstep(0.65, 0.8, wf.y));
  float sharp = smoothstep(1.2, 2.5, cellPx);
  float win = mix(0.03, lit * dot_, sharp) * step(0.0003, tanEl);
  vec3 body = vec3(0.020, 0.012, 0.040);
  vec3 glow = vec3(1.0, 0.62, 0.26) * 3.0;
  vec3 col = body + glow * win * (0.5 + 0.5 * r);
  return vec4(col, inside);
}

vec3 sky(vec3 dir, float aa) {
  float h = max(dir.y, 0.0);
  vec3 horizon = vec3(0.95, 0.36, 0.13);
  vec3 low = vec3(0.50, 0.12, 0.20);
  vec3 mid = vec3(0.09, 0.06, 0.25);
  vec3 zenith = vec3(0.015, 0.028, 0.10);
  vec3 col = mix(horizon, low, smoothstep(0.0, 0.07, h));
  col = mix(col, mid, smoothstep(0.05, 0.38, h));
  col = mix(col, zenith, smoothstep(0.3, 1.0, h));

  float mu = max(dot(dir, SUN_DIR), 0.0);
  col += vec3(1.0, 0.45, 0.18) * pow(mu, 14.0) * 0.20;
  col += vec3(1.0, 0.62, 0.30) * pow(mu, 160.0) * 1.1;
  float discMask = smoothstep(0.99992 - aa * 0.5, 0.99992 + aa * 0.5, mu);
  col += vec3(1.0, 0.62, 0.30) * 11.0 * discMask;

  // Slow high cloud, a thin deck that catches the low light. It thins to nothing by the horizon, where it would alias.
  float cloudFade = smoothstep(0.035, 0.22, dir.y);
  if (cloudFade > 0.0) {
    vec2 p = dir.xz / (dir.y + 0.12) * 1.4 + vec2(uTime * 0.012, uTime * 0.004);
    float d = fbm(p * vec2(1.0, 2.4));
    float dl = fbm(p * vec2(1.0, 2.4) + vec2(-0.12, -0.05));
    float cover = smoothstep(0.42, 0.78, d) * cloudFade;
    float lightSide = clamp((d - dl) * 5.0 + 0.5, 0.0, 1.0);
    vec3 shade = mix(vec3(0.12, 0.07, 0.20), vec3(0.95, 0.38, 0.22), lightSide);
    shade = mix(shade, vec3(1.0, 0.55, 0.30), pow(mu, 3.0) * 0.5);
    col = mix(col, shade, cover * 0.78);
  }

  // The far shore sits at the horizon and is washed by haze.
  vec4 s = shore(dir, aa);
  vec3 haze = mix(vec3(0.30, 0.12, 0.20), horizon, 0.3);
  vec3 shoreCol = mix(s.rgb, haze, 0.16);
  col = mix(col, shoreCol, s.a * step(-0.002, dir.y));
  return col;
}
`;

const DOME_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
  gl_Position = p.xyww;
}
`;

const DOME_FRAG = /* glsl */ `
varying vec3 vDir;
${SKY_CHUNK}
void main() {
  vec3 dir = normalize(vDir);
  float aa = length(fwidth(dir));
  gl_FragColor = vec4(sky(dir, aa), 1.0);
}
`;

const SEA_VERT = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const SEA_FRAG = /* glsl */ `
varying vec3 vWorld;
${SKY_CHUNK}

// Long swell and a few shorter ripples. Each wave is filtered by the ground a pixel covers, so detail that
// would shimmer at a distance is averaged out instead of sampled.
vec2 slope(vec2 p, float footprint) {
  vec2 g = vec2(0.0);
  for (int i = 0; i < 8; i++) {
    float fi = float(i);
    float ang = 0.35 + fi * 0.83 + sin(fi * 2.1) * 0.4;
    vec2 d = vec2(cos(ang), sin(ang));
    float lambda = 46.0 * pow(0.68, fi);
    float k = 6.28318 / lambda;
    float amp = lambda * 0.0021;
    float w = sqrt(9.8 * k) * 0.45;
    float keep = 1.0 - smoothstep(0.05 * lambda, 0.22 * lambda, footprint);
    g += d * amp * k * cos(k * dot(d, p) - w * uTime + fi * 1.7) * keep;
  }
  return g;
}

void main() {
  vec3 toPoint = vWorld - cameraPosition;
  float dist = length(toPoint);
  vec3 V = toPoint / dist;
  float footprint = length(fwidth(vWorld.xz));
  vec2 g = slope(vWorld.xz, footprint);
  vec3 n = normalize(vec3(-g.x, 1.0, -g.y));

  vec3 R = reflect(V, n);
  R.y = max(R.y, 0.0006);
  float aa = min(length(fwidth(R)) + 0.0006, 0.004);
  vec3 refl = sky(normalize(R), aa);

  float cosT = clamp(dot(n, -V), 0.0, 1.0);
  float fres = 0.03 + 0.97 * pow(1.0 - cosT, 5.0);
  vec3 deep = vec3(0.004, 0.016, 0.034);
  vec3 shallowTint = vec3(0.020, 0.050, 0.065);
  vec3 body = mix(deep, shallowTint, 0.25 * (1.0 - cosT)) + vec3(0.9, 0.35, 0.20) * 0.02 * (1.0 - cosT);
  vec3 col = mix(body, refl, clamp(fres, 0.0, 1.0));

  // Distance haze into the warm horizon band.
  float fog = 1.0 - exp(-dist * 0.0016);
  // A plain horizon tint: sampling the sky here would stamp the shore's blocks down the whole sea.
  vec3 horizonCol = mix(vec3(0.80, 0.30, 0.17), vec3(1.0, 0.55, 0.25), pow(max(dot(V, SUN_DIR), 0.0), 6.0));
  col = mix(col, horizonCol, fog * 0.5);
  gl_FragColor = vec4(col, 1.0);
}
`;

export function createDuskSea(): WindowScene {
  const uniforms = { uTime: { value: 0 } };
  const dome = new Mesh(
    new SphereGeometry(1, 48, 24),
    new ShaderMaterial({ uniforms, vertexShader: DOME_VERT, fragmentShader: DOME_FRAG, side: BackSide, depthWrite: false }),
  );
  dome.frustumCulled = false;
  dome.renderOrder = -1;
  const sea = new Mesh(
    new PlaneGeometry(60000, 60000, 1, 1).rotateX(-Math.PI / 2),
    new ShaderMaterial({ uniforms, vertexShader: SEA_VERT, fragmentShader: SEA_FRAG, side: DoubleSide }),
  );
  sea.frustumCulled = false;

  return {
    look: { exposure: 0.72, filmic: true },
    light: {
      sunDir: new Vector3(-0.045, 0.03, -0.9985).normalize(),
      sunColor: new Color(1.0, 0.5, 0.22),
      skyColor: new Color(0.30, 0.17, 0.34),
      bounceColor: new Color(0.42, 0.17, 0.12),
    },
    build(root: Object3D) {
      root.add(dome, sea);
    },
    update(timeSec: number) {
      uniforms.uTime.value = timeSec;
    },
    dispose() {
      for (const m of [dome, sea]) {
        m.geometry.dispose();
        (m.material as ShaderMaterial).dispose();
        m.removeFromParent();
      }
    },
  };
}
