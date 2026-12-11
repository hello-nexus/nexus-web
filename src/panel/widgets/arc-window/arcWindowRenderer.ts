import { Group, HalfFloatType, LinearFilter, Mesh, PerspectiveCamera, Scene, Vector2, Vector3, Vector4, WebGLRenderTarget, WebGLRenderer } from 'three';
import { viewBounds, type Vec3, type WindowParams } from './curvedWindow';
import { StreamStats } from './streamStats';
import { createProjectionPass } from './projectionPass';
import { createRevealMaterial, setRevealLight } from './revealMaterial';
import { frameBackLoop, revealGeometry } from './revealGeometry';
import { SCENE_EYE_HEIGHT, SCENE_UNITS_PER_INCH, type WindowScene } from './windowScene';

// The near plane sits well inside the closest the eye can come to any reveal surface (the viewing distance is at
// least 5 inches and the walls start at the display's apex); a far scene needs the long reach, a near one does not.
const NEAR = 0.5;
const FAR_SCENE = 100000;
const FAR_ROOM = 300;
const MSAA_SAMPLES = 4;
const MIN_REVEAL_IN = 0.05;
/** An eye that has not moved this far (inches) since the last frame draws nothing new. */
const EYE_EPSILON_IN = 0.0002;
/** The idle animation (a flickering lamp, steam, a breathing cat) is slow, so it is drawn every this many stream frames. */
const IDLE_ANIMATION_EVERY = 2;
// The camera never goes below the water, however far the eye is led down.
const MIN_CAMERA_HEIGHT = 1.5;

/** What an eye source returns: where the eye is at a local time, and how old the phone frame behind it is. */
export interface EyeSample {
  eye: Vec3;
  ageMs?: number;
}
export type EyeSource = (nowMs: number) => EyeSample;

export interface ArcWindowRenderer {
  /** `eyeSmoothMs` eases the drawn eye toward the params' eye; zero follows it exactly. */
  setParams(params: WindowParams, eyeSmoothMs?: number): void;
  /** Gives the eye for each frame, asked at the moment of drawing, in place of the params' eye; null goes back to the params. */
  setEyeSource(source: EyeSource | null): void;
  /** Frame pacing numbers for what this renderer has drawn. */
  readonly stats: StreamStats;
  /** Swaps the world outside the window; the old one is disposed. */
  setScene(next: WindowScene): void;
  /** Re-reads the canvas's size. */
  resize(): void;
  /** Draws one frame at a fixed time; used by tests and stills. */
  renderAt(timeSec: number): void;
  dispose(): void;
}

/**
 * Two passes with the engine the cooling view uses: the scene is drawn once from the eye into a render target
 * sized like the display, then a full-screen pass maps every display pixel through the curved surface into it.
 */
export function createArcWindowRenderer(canvas: HTMLCanvasElement, initialScene: WindowScene): ArcWindowRenderer {
  const renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const eyeScene = new Scene();
  // The scene's own objects live under a root the renderer places: a near scene is built flush against the window's opening.
  const worldRoot = new Group();
  eyeScene.add(worldRoot);
  let windowScene = initialScene;
  windowScene.build(worldRoot);
  // The reveal is drawn after the world with a cleared depth buffer: it always stands between the eye and the world.
  const revealScene = new Scene();
  const revealMaterial = createRevealMaterial(windowScene.light);
  const revealMesh = new Mesh(undefined, revealMaterial);
  revealMesh.frustumCulled = false;
  revealScene.add(revealMesh);
  let revealKey = '';
  const eyeCamera = new PerspectiveCamera(60, 1, NEAR, FAR_SCENE);
  const target = new WebGLRenderTarget(2, 2, { type: HalfFloatType, samples: MSAA_SAMPLES, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: true });
  const pass = createProjectionPass();
  pass.setImage(target.texture);
  pass.setLook(windowScene.look ?? { exposure: 0.72, filmic: true });

  renderer.autoClear = false;
  let params: WindowParams | null = null;
  let smoothMs = 0;
  let drawnEye: Vector3 | null = null;
  let lastDraw = 0;
  let eyeSource: EyeSource | null = null;
  // Set by anything that changes the picture apart from the idle animation, so the next frame is drawn.
  let dirty = true;
  let poseAge: number | undefined;
  const stats = new StreamStats();
  let raf = 0;
  const startedAt = performance.now();
  const eye = new Vector3();
  const size = new Vector2();
  const bounds = new Vector4();
  const pixels = new Vector2();

  const resize = () => {
    // The box as drawn on screen, not its layout size: a panel scales its tiles by a transform, and rendering at the
    // layout size would then be stretched blurry across the display.
    const box = canvas.getBoundingClientRect();
    const w = Math.max(2, Math.round(box.width));
    const h = Math.max(2, Math.round(box.height));
    renderer.setSize(w, h, false);
    const px = renderer.getPixelRatio();
    target.setSize(Math.round(w * px), Math.round(h * px));
    dirty = true;
  };

  const draw = (timeSec: number, pre?: EyeSample | null) => {
    if (!params) return;
    // Ease the drawn eye toward the target; a first frame, or no smoothing, lands on it at once.
    const dtMs = lastDraw ? Math.min(250, Math.max(0, (timeSec - lastDraw) * 1000)) : 0;
    lastDraw = timeSec;
    const sourced = pre !== undefined ? pre : eyeSource ? eyeSource(performance.now()) : null;
    poseAge = sourced?.ageMs;
    const goal = sourced ? sourced.eye : params.eye;
    if (!drawnEye || smoothMs <= 0 || sourced) drawnEye = new Vector3(goal.x, goal.y, goal.z);
    else drawnEye.lerp(new Vector3(goal.x, goal.y, goal.z), 1 - Math.exp(-dtMs / smoothMs));
    const view: WindowParams = { ...params, eye: { x: drawnEye.x, y: drawnEye.y, z: drawnEye.z } };
    const b = viewBounds(view);
    // The camera rests at a fixed height above the sea and moves with the eye's offset; the display plane is
    // the camera's own frame, so the eye's z is the viewing distance rather than a world coordinate.
    const near = windowScene.mode === 'near';
    if (near) {
      // A near scene is in the display's own frame, in inches: the eye is where it is, and the scene stands flush behind the opening.
      eyeCamera.position.set(view.eye.x, view.eye.y, view.eye.z);
      // The room's open front is the display's apex plane, so every ray through the bulge, side or center, runs inside the room.
      worldRoot.position.set(0, 0, 0);
    } else {
      eyeCamera.position.set(view.eye.x * SCENE_UNITS_PER_INCH, Math.max(MIN_CAMERA_HEIGHT, SCENE_EYE_HEIGHT + view.eye.y * SCENE_UNITS_PER_INCH), 0);
      worldRoot.position.set(0, 0, 0);
    }
    const far = near ? FAR_ROOM : FAR_SCENE;
    eyeCamera.projectionMatrix.makePerspective(b.minX * NEAR, b.maxX * NEAR, b.maxY * NEAR, b.minY * NEAR, NEAR, far);
    eyeCamera.projectionMatrixInverse.copy(eyeCamera.projectionMatrix).invert();
    eyeCamera.updateMatrixWorld();
    windowScene.update(timeSec);
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(eyeScene, eyeCamera);
    // The walls always close the opening, however thin the reveal is set: without them the display's edges let rays
    // out past the frame.
    const reveal = Math.max(MIN_REVEAL_IN, params.revealIn ?? 0);
    {
      const key = `${params.widthIn}|${params.heightIn}|${params.curveRad}|${params.mount}|${reveal}`;
      if (key !== revealKey) {
        revealKey = key;
        windowScene.setOpening?.(frameBackLoop(params, reveal));
        revealMesh.geometry.dispose();
        revealMesh.geometry = revealGeometry(params, reveal);
        revealMaterial.uniforms.uDepthIn.value = reveal;
        const curved = Math.abs(params.curveRad) >= 1e-4;
        revealMaterial.uniforms.uRadius.value = curved ? (params.mount === 'vertical' ? params.heightIn : params.widthIn) / params.curveRad : 0;
        revealMaterial.uniforms.uVertical.value = params.mount === 'vertical' ? 1 : 0;
      }
      // The walls are modeled in the display frame; around the camera that frame is offset by the eye.
      if (near) revealMesh.position.set(0, 0, 0);
      else revealMesh.position.copy(eyeCamera.position).sub(eye.set(view.eye.x, view.eye.y, view.eye.z));
      renderer.clearDepth();
      renderer.render(revealScene, eyeCamera);
    }
    renderer.setRenderTarget(null);
    eye.set(view.eye.x, view.eye.y, view.eye.z);
    size.set(params.widthIn, params.heightIn);
    bounds.set(b.minX, b.maxX, b.minY, b.maxY);
    pass.setUniforms(eye, size, params.curveRad, params.mount === 'vertical', bounds, pixels.set(target.width, target.height));
    renderer.clear();
    renderer.render(pass.scene, pass.camera);
  };

  // The device takes frames at the stream's rate, which the streamhost passes in the page's address; drawing faster
  // only burns the CPU and GPU. Elsewhere (an editor preview) the page draws at the display's own rate.
  const streamHz = Math.min(60, Math.max(1, Number(new URLSearchParams(window.location.search).get('streamFps')) || 60));
  let emaDt = 16.7;
  let lastTick = 0;
  let ticks = 0;
  let sinceDraw = 0;
  let lastSourcedEye: Vector3 | null = null;
  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    stats.raf(now);
    if (lastTick > 0) emaDt = emaDt * 0.9 + (now - lastTick) * 0.1;
    lastTick = now;
    if (document.hidden) return;
    // Every n-th display frame, n fixed by the ratio of the two rates, so the steps are even instead of drifting
    // between long and short.
    ticks++;
    if (ticks < Math.max(1, Math.round(1000 / streamHz / emaDt))) return;
    ticks = 0;
    // Draw only when something moved: the eye, the settings, or the slow idle animation's own tick.
    const began = performance.now();
    const sourced = eyeSource ? eyeSource(began) : null;
    let moved = dirty;
    if (sourced) {
      const e = sourced.eye;
      if (!lastSourcedEye || Math.abs(e.x - lastSourcedEye.x) + Math.abs(e.y - lastSourcedEye.y) + Math.abs(e.z - lastSourcedEye.z) > EYE_EPSILON_IN) moved = true;
      lastSourcedEye = new Vector3(e.x, e.y, e.z);
    }
    sinceDraw++;
    if (!moved && sinceDraw < IDLE_ANIMATION_EVERY) return;
    dirty = false;
    sinceDraw = 0;
    draw((began - startedAt) / 1000, sourced);
    stats.draw(now, performance.now() - began, poseAge);
  };
  resize();
  raf = requestAnimationFrame(loop);

  return {
    setScene(next) {
      windowScene.dispose();
      windowScene = next;
      windowScene.build(worldRoot);
      pass.setLook(windowScene.look ?? { exposure: 0.72, filmic: true });
      setRevealLight(revealMaterial, windowScene.light);
      revealKey = '';
      dirty = true;
    },
    setParams(next, eyeSmoothMs = 0) { params = next; smoothMs = eyeSmoothMs; dirty = true; },
    setEyeSource(source) { eyeSource = source; lastSourcedEye = null; dirty = true; },
    stats,
    resize,
    renderAt: draw,
    dispose() {
      cancelAnimationFrame(raf);
      windowScene.dispose();
      revealMesh.geometry.dispose();
      revealMaterial.dispose();
      pass.dispose();
      target.dispose();
      renderer.dispose();
    },
  };
}
