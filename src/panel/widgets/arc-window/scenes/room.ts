import {
  AdditiveBlending, BufferGeometry, Color, DataTexture, DoubleSide, Float32BufferAttribute, FrontSide, Group, LinearFilter, Mesh,
  PlaneGeometry, RGBAFormat, ShaderMaterial, Sprite, SpriteMaterial, UnsignedByteType, Vector2, Vector3, type Object3D,
} from 'three';
import type { WindowScene } from '../windowScene';
import { bakeLighting, type BakeLight } from './room/bake';
import { buildFunnel, FUNNEL_SURFACE } from './room/funnel';
import type { OpeningLoop } from '../revealGeometry';
import type { MeshBuilder } from './room/meshBuilder';
import { lin } from './room/meshBuilder';
import { buildRoom, PAT, ROOM, ROOM_BOX, type Placed } from './room/roomLayout';

// A cozy diorama room behind the window: a lamp-lit corner of a small room, rounded and clay-like, with the evening
// in its window. The lighting is baked once, so the room draws as cheaply as flat color and the Arc's 30 Hz stream
// has frames to spare; only the lamp's glow, the string lights, the steam and the cat's breath move.

const COMMON = /* glsl */ `
float hash21(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y);
}
`;

const ROOM_VERT = /* glsl */ `
attribute vec3 aAlbedo;
attribute vec3 aLamp;
attribute vec3 aFill;
attribute float aPat;
varying vec3 vP;
varying vec3 vN;
varying vec3 vAlbedo;
varying vec3 vLamp;
varying vec3 vFill;
varying float vPat;
void main() {
  vP = position;
  vN = normal;
  vAlbedo = aAlbedo;
  vLamp = aLamp;
  vFill = aFill;
  vPat = aPat;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const ROOM_FRAG = /* glsl */ `
uniform float uLamp;
uniform vec2 uRug;
varying vec3 vP;
varying vec3 vN;
varying vec3 vAlbedo;
varying vec3 vLamp;
varying vec3 vFill;
varying float vPat;
${COMMON}
float ring(float r, float a, float b, float fw) { return smoothstep(a - fw, a + fw, r) * (1.0 - smoothstep(b - fw, b + fw, r)); }
void main() {
  vec3 albedo = vAlbedo;
  if (vPat > 0.5 && vPat < 1.5) {
    // Floorboards: seams and a tint per board, faded out when a board is under a pixel.
    float u = (vP.x + 6.0) / 0.85;
    float id = floor(u);
    float f = fract(u);
    float fw = fwidth(u) * 1.5;
    float seam = smoothstep(0.0, 0.035 + fw, f) * smoothstep(0.0, 0.035 + fw, 1.0 - f);
    float fade = 1.0 - smoothstep(0.25, 0.6, fw);
    albedo *= (0.9 + 0.18 * hash21(vec2(id, 3.0))) * mix(1.0, mix(0.6, 1.0, seam), fade);
  } else if (vPat > 1.5 && vPat < 2.5) {
    float t = abs(vN.z) > 0.5 ? vP.x : vP.z;
    float fw = fwidth(t) * 5.5;
    float s = smoothstep(0.35, 0.65, sin(t * 4.0) * 0.5 + 0.5);
    albedo *= 1.0 + 0.22 * (s - 0.5) * (1.0 - smoothstep(0.5, 1.5, fw));
  } else if (vPat > 2.5 && vPat < 3.5) {
    float r = length(vP.xz - uRug);
    float fw = fwidth(r) * 1.2;
    vec3 cream = vec3(0.84, 0.66, 0.34);
    vec3 mustard = vec3(0.70, 0.36, 0.06);
    vec3 terracotta = vec3(0.54, 0.14, 0.06);
    vec3 col = albedo;
    col = mix(col, cream, ring(r, 2.7, 3.2, fw));
    col = mix(col, mustard, ring(r, 1.75, 2.05, fw));
    col = mix(col, cream, ring(r, 1.2, 1.3, fw));
    col = mix(col, terracotta, 1.0 - smoothstep(0.7 - fw, 0.7 + fw, r));
    albedo = col;
  } else if (vPat > 4.5) {
    // Ceiling beams across the room: dark timber bands with soft edges, faded when a band is under a pixel.
    float t = vP.z / 2.2;
    float f = fract(t);
    float fw = fwidth(t) * 1.5;
    float beam = smoothstep(0.0, 0.03 + fw, f) * (1.0 - smoothstep(0.17 - fw, 0.17 + 0.03 + fw, f));
    float fade = 1.0 - smoothstep(0.25, 0.6, fw);
    albedo = mix(albedo, vec3(0.20, 0.09, 0.035), beam * fade * 0.9);
  } else if (vPat > 3.5) {
    float px = length(fwidth(vP));
    float g = vnoise(vec2(vP.x * 3.0 + vP.z * 2.0, vP.y * 38.0 + vP.z * 5.0));
    albedo *= 1.0 + (g - 0.5) * 0.22 * (1.0 - smoothstep(0.02, 0.06, px));
  }
  vec3 col = albedo * (vFill + vLamp * uLamp);
  gl_FragColor = vec4(col, 1.0);
}
`;

const EMISSIVE_VERT = /* glsl */ `
attribute vec3 aAlbedo;
varying vec3 vAlbedo;
varying vec3 vN;
void main() { vAlbedo = aAlbedo; vN = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const EMISSIVE_FRAG = /* glsl */ `
uniform float uLamp;
uniform float uGain;
varying vec3 vAlbedo;
varying vec3 vN;
void main() { float shade = 0.78 + 0.34 * normalize(vN).y; gl_FragColor = vec4(vAlbedo * uGain * uLamp * shade, 1.0); }
`;

const SKY_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const SKY_FRAG = /* glsl */ `
uniform float uTime;
varying vec2 vUv;
${COMMON}
void main() {
  vec2 uv = vUv;
  vec3 top = vec3(0.012, 0.022, 0.12);
  vec3 mid = vec3(0.10, 0.06, 0.26);
  vec3 low = vec3(0.62, 0.24, 0.26);
  vec3 glow = vec3(1.0, 0.52, 0.30);
  vec3 col = mix(low, mid, smoothstep(0.12, 0.55, uv.y));
  col = mix(col, top, smoothstep(0.5, 1.0, uv.y));
  col += glow * pow(max(0.0, 1.0 - uv.y * 3.2), 2.0) * 0.9;
  // Stars, twinkling slowly.
  vec2 cell = floor(uv * vec2(34.0, 30.0));
  vec2 f = fract(uv * vec2(34.0, 30.0)) - 0.5;
  float h = hash21(cell);
  float star = step(0.93, h) * smoothstep(0.16, 0.0, length(f - (vec2(hash21(cell + 3.0), hash21(cell + 7.0)) - 0.5) * 0.5));
  col += vec3(0.8, 0.85, 1.0) * star * (0.55 + 0.45 * sin(uTime * (0.6 + h * 1.4) + h * 40.0)) * smoothstep(0.3, 0.7, uv.y) * 1.6;
  // A crescent moon.
  vec2 mp = (uv - vec2(0.74, 0.72)) * vec2(0.9, 1.0);
  float moon = smoothstep(0.075, 0.068, length(mp)) * (1.0 - smoothstep(0.06, 0.066, length(mp - vec2(0.03, 0.012))));
  col += vec3(1.0, 0.92, 0.7) * moon * 2.4;
  col += vec3(1.0, 0.85, 0.6) * smoothstep(0.2, 0.0, length(mp)) * 0.12;
  // Roofs along the bottom, with a few lit windows.
  float roof = 0.08 + 0.05 * hash21(vec2(floor(uv.x * 9.0), 1.0)) + 0.03 * step(0.5, hash21(vec2(floor(uv.x * 9.0), 4.0)));
  float inside = smoothstep(roof + 0.004, roof - 0.004, uv.y);
  vec3 roofCol = vec3(0.07, 0.04, 0.12);
  vec2 wc = vec2(fract(uv.x * 9.0 * 3.0), fract(uv.y * 22.0));
  float lit = step(0.8, hash21(floor(vec2(uv.x * 27.0, uv.y * 22.0)))) * step(0.15, wc.x) * step(wc.x, 0.8) * step(0.2, wc.y) * step(wc.y, 0.8) * step(uv.y, roof - 0.015);
  roofCol += vec3(1.0, 0.7, 0.35) * lit * 1.4;
  col = mix(col, roofCol, inside);
  gl_FragColor = vec4(col, 1.0);
}
`;

function geometryOf(b: MeshBuilder, lamp: Float32Array, fill: Float32Array): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(b.position, 3));
  g.setAttribute('normal', new Float32BufferAttribute(b.normal, 3));
  g.setAttribute('aAlbedo', new Float32BufferAttribute(b.color, 3));
  g.setAttribute('aLamp', new Float32BufferAttribute(lamp, 3));
  g.setAttribute('aFill', new Float32BufferAttribute(fill, 3));
  g.setAttribute('aPat', new Float32BufferAttribute(b.pattern, 1));
  g.setIndex(b.index);
  return g;
}

/** A soft round falloff, built by hand so it needs no canvas. */
function glowTexture(): DataTexture {
  const n = 64;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const r = Math.hypot((x + 0.5) / n - 0.5, (y + 0.5) / n - 0.5) * 2;
      const a = Math.pow(Math.max(0, 1 - r), 2.2);
      const i = (y * n + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = Math.round(a * 255);
    }
  }
  const t = new DataTexture(data, n, n, RGBAFormat, UnsignedByteType);
  t.magFilter = LinearFilter;
  t.minFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}

export function createRoomScene(): WindowScene {
  const placed: Placed = buildRoom();
  const { builder, cat, emissive, anchors } = placed;

  // Bake the lighting for the room and the cat together, the cat placed where it lies.
  const pivot = anchors.catPivot;
  const catWorld = cat.position.map((v, i) => v + pivot[i % 3]);
  const positions = [...builder.position, ...catWorld];
  const normals = [...builder.normal, ...cat.normal];
  const bake = (from: number, to: number, occluders: typeof builder.occluders) => bakeLighting({
    positions: positions.slice(from * 3, to * 3),
    normals: normals.slice(from * 3, to * 3),
    room: ROOM_BOX,
    occluders,
    lamp: placed.lampLights,
    fill: placed.fillLights,
    ambient: { sky: [0.34, 0.25, 0.27], ground: [0.22, 0.15, 0.11] },
    aoRays: 10,
    aoReach: 2.6,
  });
  const total = positions.length / 3;
  const mainN = builder.position.length / 3;
  const roomBake = bake(0, mainN, [...builder.occluders, placed.catHull]);
  const catBake = bake(mainN, total, builder.occluders);
  const baked = {
    lamp: new Float32Array([...roomBake.lamp, ...catBake.lamp]),
    fill: new Float32Array([...roomBake.fill, ...catBake.fill]),
  };
  const mainCount = builder.position.length / 3;
  const roomGeo = geometryOf(builder, baked.lamp.slice(0, mainCount * 3), baked.fill.slice(0, mainCount * 3));
  const catGeo = geometryOf(cat, baked.lamp.slice(mainCount * 3), baked.fill.slice(mainCount * 3));

  const uniforms = { uLamp: { value: 1 }, uRug: { value: new Vector2(anchors.rugCenter[0], anchors.rugCenter[1]) } };
  const roomMat = new ShaderMaterial({ uniforms, vertexShader: ROOM_VERT, fragmentShader: ROOM_FRAG, side: FrontSide });
  const roomMesh = new Mesh(roomGeo, roomMat);
  roomMesh.frustumCulled = false;
  const catMesh = new Mesh(catGeo, roomMat);
  catMesh.position.set(pivot[0], pivot[1], pivot[2]);
  catMesh.frustumCulled = false;

  const emissiveGeo = new BufferGeometry();
  emissiveGeo.setAttribute('position', new Float32BufferAttribute(emissive.position, 3));
  emissiveGeo.setAttribute('normal', new Float32BufferAttribute(emissive.normal, 3));
  emissiveGeo.setAttribute('aAlbedo', new Float32BufferAttribute(emissive.color, 3));
  emissiveGeo.setIndex(emissive.index);
  const emissiveMat = new ShaderMaterial({ uniforms: { uLamp: uniforms.uLamp, uGain: { value: 1.25 } }, vertexShader: EMISSIVE_VERT, fragmentShader: EMISSIVE_FRAG, side: DoubleSide });
  const emissiveMesh = new Mesh(emissiveGeo, emissiveMat);
  emissiveMesh.frustumCulled = false;

  const w = anchors.windowRect;
  const skyUniforms = { uTime: { value: 0 } };
  const skyMat = new ShaderMaterial({ uniforms: skyUniforms, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG });
  const sky = new Mesh(new PlaneGeometry(w.w, w.h), skyMat);
  sky.position.set(w.x, w.y, w.z);
  sky.frustumCulled = false;

  const glowMap = glowTexture();
  const glows: { sprite: Sprite; base: number; phase: number }[] = [];
  const addGlow = (p: Vector3, size: number, color: Color, opacity: number, phase: number) => {
    const m = new SpriteMaterial({ map: glowMap, color, blending: AdditiveBlending, transparent: true, depthWrite: false, opacity });
    const s = new Sprite(m);
    s.position.copy(p);
    s.scale.set(size, size, 1);
    glows.push({ sprite: s, base: opacity, phase });
    return s;
  };
  const group = new Group();
  const lampGlow = addGlow(new Vector3(...anchors.lampBulb), 3.6, new Color(1.0, 0.5, 0.2), 0.55, 0);
  const lampHalo = addGlow(new Vector3(...anchors.lampBulb), 5, new Color(1.0, 0.45, 0.15), 0.1, 1);
  anchors.pendants.forEach((q, i) => addGlow(new Vector3(...q), 3.0, new Color(1.0, 0.6, 0.28), 0.45, 3 + i));
  anchors.bulbs.forEach((p, i) => addGlow(new Vector3(...p), 0.75, new Color(1.0, 0.65, 0.3), 0.8, i * 1.7));
  addGlow(new Vector3(w.x, w.y, w.z + 0.4), 5.6, new Color(0.22, 0.28, 0.7), 0.1, 2);
  void lampGlow; void lampHalo;

  const steam: Sprite[] = [];
  for (let i = 0; i < 5; i++) {
    const m = new SpriteMaterial({ map: glowMap, color: new Color(1, 0.94, 0.86), transparent: true, depthWrite: false, opacity: 0 });
    const s = new Sprite(m);
    steam.push(s);
  }

  // The funnel: the room's walls from the frame's back edge out to the room proper, rebuilt whenever the opening changes.
  const funnelMesh = new Mesh(new BufferGeometry(), roomMat);
  funnelMesh.frustumCulled = false;
  const funnelAlbedo = (surface: number, y: number): [number, number, number] => {
    if (surface === FUNNEL_SURFACE.floor) return [0.62, 0.42, 0.26];
    if (surface === FUNNEL_SURFACE.ceiling) return [0.92, 0.82, 0.7];
    // Walls carry the same wainscot band as the room's own.
    return y < ROOM.floorY + 1.5 ? [0.42, 0.64, 0.6] : [0.88, 0.7, 0.56];
  };
  const bakeFunnel = (opening: OpeningLoop) => {
    const f = buildFunnel(opening, { halfW: ROOM.halfW, floorY: ROOM.floorY, ceilY: ROOM.ceilY, zEnd: -ROOM.splay });
    const count = f.position.length / 3;
    const color: number[] = [];
    const pattern: number[] = [];
    for (let i = 0; i < count; i++) {
      const surface = f.surface[i];
      const c = lin(funnelAlbedo(surface, f.position[i * 3 + 1]));
      color.push(c[0], c[1], c[2]);
      pattern.push(surface === FUNNEL_SURFACE.floor ? PAT.planks : surface === FUNNEL_SURFACE.ceiling ? PAT.beams : PAT.wallpaper);
    }
    const lights: BakeLight[] = placed.lampLights;
    const baked = bakeLighting({
      positions: f.position,
      normals: f.normal,
      room: ROOM_BOX,
      occluders: [...builder.occluders, placed.catHull],
      lamp: lights,
      fill: placed.fillLights,
      ambient: { sky: [0.34, 0.25, 0.27], ground: [0.22, 0.15, 0.11] },
      aoRays: 8,
      aoReach: 2.2,
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(f.position, 3));
    g.setAttribute('normal', new Float32BufferAttribute(f.normal, 3));
    g.setAttribute('aAlbedo', new Float32BufferAttribute(color, 3));
    g.setAttribute('aLamp', new Float32BufferAttribute(baked.lamp, 3));
    g.setAttribute('aFill', new Float32BufferAttribute(baked.fill, 3));
    g.setAttribute('aPat', new Float32BufferAttribute(pattern, 1));
    g.setIndex(f.index);
    funnelMesh.geometry.dispose();
    funnelMesh.geometry = g;
  };

  return {
    mode: 'near',
    setOpening: bakeFunnel,
    look: { exposure: 0.92, filmic: true },
    light: {
      sunDir: new Vector3(0.5, -0.25, -0.8).normalize(),
      sunColor: new Color(1.0, 0.6, 0.3),
      skyColor: new Color(0.46, 0.34, 0.32),
      bounceColor: new Color(0.5, 0.3, 0.2),
    },
    build(root: Object3D) {
      group.add(roomMesh, funnelMesh, catMesh, emissiveMesh, sky, ...glows.map(g => g.sprite), ...steam);
      root.add(group);
    },
    update(t: number) {
      // The lamp breathes, never flashes: a slow swell with a little shimmer.
      uniforms.uLamp.value = 1 + 0.03 * Math.sin(t * 1.7) + 0.02 * Math.sin(t * 5.3 + 2) + 0.01 * Math.sin(t * 13 + 1);
      skyUniforms.uTime.value = t;
      for (const g of glows) g.sprite.material.opacity = g.base * (0.88 + 0.12 * Math.sin(t * 1.3 + g.phase) + 0.03 * Math.sin(t * 7 + g.phase * 3));
      catMesh.scale.y = 1 + 0.03 * Math.sin(t * 1.5);
      const mug = anchors.mug;
      steam.forEach((s, i) => {
        const phase = (t * 0.16 + i / steam.length) % 1;
        s.position.set(mug[0] + Math.sin(phase * 7 + i * 2) * 0.09 * phase, mug[1] + 0.22 + phase * 1.35, mug[2]);
        const size = 0.22 + phase * 0.7;
        s.scale.set(size, size, 1);
        s.material.opacity = 0.1 * Math.pow(Math.sin(Math.PI * phase), 1.3);
      });
    },
    dispose() {
      for (const m of [roomMesh, funnelMesh, catMesh, emissiveMesh, sky]) m.geometry.dispose();
      for (const m of [roomMat, emissiveMat, skyMat]) m.dispose();
      for (const g of glows) g.sprite.material.dispose();
      for (const s of steam) s.material.dispose();
      glowMap.dispose();
      group.removeFromParent();
    },
  };
}
