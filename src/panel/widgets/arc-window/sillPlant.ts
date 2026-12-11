import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, ShaderMaterial, Vector3 } from 'three';
import { cylinderPoint, type WindowParams } from './curvedWindow';
import type { SceneLight } from './windowScene';

// A small potted plant on the sill, the one piece of near detail. It sits in the opening between the display and
// the outer edge, so it parallaxes against both the walls and the world beyond.

export type PlantParams = Pick<WindowParams, 'widthIn' | 'heightIn' | 'curveRad' | 'mount'>;

export interface PlantBuffers {
  position: number[];
  normal: number[];
  color: number[];
  index: number[];
}

/** The sill has to hold the pot with room to spare. */
export const PLANT_MIN_REVEAL_IN = 0.8;
const POT_TOP_R = 0.26;
const POT_BOTTOM_R = 0.18;
const POT_H = 0.34;
const POT_SIDES = 18;
const LEAVES = 9;
const LEAF_STEPS = 8;
const POT_COLOR: readonly number[] = [0.50, 0.22, 0.13];
const SOIL_COLOR: readonly number[] = [0.07, 0.05, 0.04];

function push(b: PlantBuffers, p: Vector3, n: Vector3, c: readonly number[]): number {
  b.position.push(p.x, p.y, p.z);
  b.normal.push(n.x, n.y, n.z);
  b.color.push(c[0], c[1], c[2]);
  return b.position.length / 3 - 1;
}

/** Where the plant stands: on the sill plane, to one side of center, halfway through the reveal's depth. */
export function plantBase(p: PlantParams, revealIn: number): Vector3 {
  const edge = cylinderPoint(0.5 + 0.2, 0, p);
  return new Vector3(edge.x, edge.y, edge.z - revealIn * 0.5);
}

/** The pot, soil and leaves as raw buffers, in the display frame. Leaves are fixed by index, so the plant never changes between builds. */
export function plantBuffers(p: PlantParams, revealIn: number): PlantBuffers {
  const b: PlantBuffers = { position: [], normal: [], color: [], index: [] };
  if (revealIn < PLANT_MIN_REVEAL_IN) return b;
  const base = plantBase(p, revealIn);
  // The pot: a tapered ring and a dark soil disc.
  const ringBase = b.position.length / 3;
  for (let i = 0; i <= POT_SIDES; i++) {
    const a = (i / POT_SIDES) * Math.PI * 2;
    const cx = Math.cos(a);
    const cz = Math.sin(a);
    const n = new Vector3(cx, 0.25, cz).normalize();
    push(b, new Vector3(base.x + cx * POT_BOTTOM_R, base.y, base.z + cz * POT_BOTTOM_R), n, POT_COLOR.map(v => v * 0.7));
    push(b, new Vector3(base.x + cx * POT_TOP_R, base.y + POT_H, base.z + cz * POT_TOP_R), n, POT_COLOR);
  }
  for (let i = 0; i < POT_SIDES; i++) {
    const a = ringBase + i * 2;
    b.index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const soilCenter = push(b, new Vector3(base.x, base.y + POT_H - 0.03, base.z), new Vector3(0, 1, 0), SOIL_COLOR);
  const soilRing = b.position.length / 3;
  for (let i = 0; i <= POT_SIDES; i++) {
    const a = (i / POT_SIDES) * Math.PI * 2;
    push(b, new Vector3(base.x + Math.cos(a) * (POT_TOP_R - 0.02), base.y + POT_H - 0.03, base.z + Math.sin(a) * (POT_TOP_R - 0.02)), new Vector3(0, 1, 0), SOIL_COLOR);
  }
  for (let i = 0; i < POT_SIDES; i++) b.index.push(soilCenter, soilRing + i + 1, soilRing + i);

  // Leaves: arching blades fanned around the pot, each a little different but fixed by its index.
  const top = new Vector3(base.x, base.y + POT_H - 0.03, base.z);
  for (let l = 0; l < LEAVES; l++) {
    const az = l * 2.399963 + 0.4; // golden angle, so no two leaves line up
    const len = 0.95 + 0.55 * ((l * 0.618) % 1);
    const lift = 0.55 + 0.35 * ((l * 0.37) % 1);
    const dir = new Vector3(Math.cos(az), 0, Math.sin(az));
    const side = new Vector3(-Math.sin(az), 0, Math.cos(az));
    const first = b.position.length / 3;
    for (let k = 0; k <= LEAF_STEPS; k++) {
      const t = k / LEAF_STEPS;
      const out = len * Math.sin(t * 1.15) * (1 - lift * 0.45);
      const up = len * lift * (t - 0.55 * t * t) * 1.6;
      const center = new Vector3(top.x + dir.x * out, top.y + up, top.z + dir.z * out);
      const ahead = (t + 0.01);
      const tangent = new Vector3(
        dir.x * len * Math.sin(ahead * 1.15) * (1 - lift * 0.45) - dir.x * out,
        len * lift * (ahead - 0.55 * ahead * ahead) * 1.6 - up,
        dir.z * len * Math.sin(ahead * 1.15) * (1 - lift * 0.45) - dir.z * out,
      ).normalize();
      const normal = new Vector3().crossVectors(side, tangent).normalize();
      const width = 0.015 + 0.15 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.95 + 0.05)), 0.8);
      const tone = 0.7 + 0.3 * t + 0.1 * ((l * 0.53) % 1);
      const c = [0.09 * tone, 0.30 * tone, 0.08 * tone];
      push(b, center.clone().addScaledVector(side, -width), normal, c);
      push(b, center.clone().addScaledVector(side, width), normal, c);
    }
    for (let k = 0; k < LEAF_STEPS; k++) {
      const a = first + k * 2;
      b.index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  return b;
}

export function plantGeometry(p: PlantParams, revealIn: number): BufferGeometry {
  const b = plantBuffers(p, revealIn);
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(b.position, 3));
  g.setAttribute('normal', new Float32BufferAttribute(b.normal, 3));
  g.setAttribute('color', new Float32BufferAttribute(b.color, 3));
  g.setIndex(b.index);
  return g;
}

const VERT = /* glsl */ `
varying vec3 vN;
varying vec3 vWorld;
varying vec3 vColor;
void main() {
  vN = normal;
  vColor = color;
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
varying vec3 vN;
varying vec3 vWorld;
varying vec3 vColor;
void main() {
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 N = faceforward(normalize(vN), -V, normalize(vN));
  vec3 ambient = mix(uBounceColor, uSkyColor, N.y * 0.5 + 0.5);
  float wrap = clamp((dot(N, uSunDir) + 0.4) / 1.4, 0.0, 1.0);
  float rim = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.0);
  vec3 col = vColor * (ambient * 1.1 + uSunColor * wrap * 0.8) + uSkyColor * rim * 0.25;
  gl_FragColor = vec4(col, 1.0);
}
`;

export function createPlantMaterial(light: SceneLight): ShaderMaterial {
  const m = new ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    side: DoubleSide,
    vertexColors: true,
    uniforms: {
      uSunDir: { value: new Vector3() },
      uSunColor: { value: new Color() },
      uSkyColor: { value: new Color() },
      uBounceColor: { value: new Color() },
    },
  });
  setPlantLight(m, light);
  return m;
}

export function setPlantLight(m: ShaderMaterial, light: SceneLight): void {
  m.uniforms.uSunDir.value.copy(light.sunDir);
  m.uniforms.uSunColor.value.copy(light.sunColor);
  m.uniforms.uSkyColor.value.copy(light.skyColor);
  m.uniforms.uBounceColor.value.copy(light.bounceColor);
}
