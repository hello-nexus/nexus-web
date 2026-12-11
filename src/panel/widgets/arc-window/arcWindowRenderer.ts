import { Group, HalfFloatType, LinearFilter, Mesh, PerspectiveCamera, Scene, Vector2, Vector3, Vector4, WebGLRenderTarget, WebGLRenderer } from 'three';
import { viewBounds, type ArcMount, type Vec3, type WindowParams } from './curvedWindow';
import { REVEAL_RANGE } from './arcWindowConfig';
import { createProjectionPass } from './projectionPass';
import { createRevealMaterial, setRevealLight } from './revealMaterial';
import { frameBackLoop, revealGeometry } from './revealGeometry';
import { SCENE_EYE_HEIGHT, SCENE_UNITS_PER_INCH, type SceneLook, type WindowScene } from './windowScene';

// The near plane sits well inside the closest the eye can come to any reveal surface; a far scene needs the long
// reach, a near one does not.
const NEAR = 0.5;
const FAR_SCENE = 100000;
const FAR_ROOM = 300;
const MSAA_SAMPLES = 4;
/** An eye that has not moved this far (inches) since the last frame draws nothing new. */
const EYE_EPSILON_IN = 0.0002;
/** The idle animation (a flickering lamp, steam, a breathing cat) is slow, so it is drawn every this many stream frames. */
const IDLE_ANIMATION_EVERY = 2;
// The camera never goes below the water, however far the eye is led down.
const MIN_CAMERA_HEIGHT = 1.5;
const DEFAULT_LOOK: SceneLook = { exposure: 0.72 };

/** What an eye source returns: where the eye is at a local time. */
export interface EyeSample {
  eye: Vec3;
}
export type EyeSource = (nowMs: number) => EyeSample;

export interface ArcWindowRenderer {
  setParams(params: WindowParams): void;
  /** Gives the eye for each frame, asked at the moment of drawing, in place of the params' eye; null goes back to the params. */
  setEyeSource(source: EyeSource | null): void;
  /** Swaps the world outside the window; the old one is disposed. */
  setScene(next: WindowScene): void;
  /** Re-reads the canvas's size. */
  resize(): void;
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
  const eyeCamera = new PerspectiveCamera(60, 1, NEAR, FAR_SCENE);
  const target = new WebGLRenderTarget(2, 2, { type: HalfFloatType, samples: MSAA_SAMPLES, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: true });
  const pass = createProjectionPass();
  pass.setImage(target.texture);
  pass.setLook(windowScene.look ?? DEFAULT_LOOK);

  renderer.autoClear = false;
  let params: WindowParams | null = null;
  let eyeSource: EyeSource | null = null;
  // Set by anything that changes the picture apart from the idle animation, so the next frame is drawn.
  let dirty = true;
  let contextLost = false;
  let raf = 0;
  const startedAt = performance.now();
  const eye = new Vector3();
  const size = new Vector2();
  const bounds = new Vector4();
  const pixels = new Vector2();
  // The params with the eye of the frame being drawn.
  const view: WindowParams = { widthIn: 0, heightIn: 0, curveRad: 0, mount: 'vertical', revealIn: 0, eye: { x: 0, y: 0, z: 0 } };
  // What the cached bounds and the reveal were built for; both are rebuilt only when these change.
  const boundsFor = { widthIn: NaN, heightIn: NaN, curveRad: NaN, mount: 'vertical' as ArcMount, x: NaN, y: NaN, z: NaN };
  const revealFor = { widthIn: NaN, heightIn: NaN, curveRad: NaN, mount: 'vertical' as ArcMount, reveal: NaN };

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

  // The walls always close the opening, however thin the reveal is set: without them the display's edges let rays
  // out past the frame. The scene's own walls follow the frame's back edge, so they are rebuilt first.
  const syncReveal = (p: WindowParams) => {
    const reveal = Math.max(REVEAL_RANGE.min, p.revealIn ?? 0);
    if (p.widthIn === revealFor.widthIn && p.heightIn === revealFor.heightIn && p.curveRad === revealFor.curveRad && p.mount === revealFor.mount && reveal === revealFor.reveal) return;
    revealFor.widthIn = p.widthIn;
    revealFor.heightIn = p.heightIn;
    revealFor.curveRad = p.curveRad;
    revealFor.mount = p.mount;
    revealFor.reveal = reveal;
    windowScene.setOpening?.(frameBackLoop(p, reveal));
    revealMesh.geometry.dispose();
    revealMesh.geometry = revealGeometry(p, reveal);
    revealMaterial.uniforms.uDepthIn.value = reveal;
    const curved = Math.abs(p.curveRad) >= 1e-4;
    revealMaterial.uniforms.uRadius.value = curved ? (p.mount === 'vertical' ? p.heightIn : p.widthIn) / p.curveRad : 0;
    revealMaterial.uniforms.uVertical.value = p.mount === 'vertical' ? 1 : 0;
  };

  const syncBounds = (v: WindowParams) => {
    const e = v.eye;
    if (v.widthIn === boundsFor.widthIn && v.heightIn === boundsFor.heightIn && v.curveRad === boundsFor.curveRad && v.mount === boundsFor.mount && e.x === boundsFor.x && e.y === boundsFor.y && e.z === boundsFor.z) return;
    boundsFor.widthIn = v.widthIn;
    boundsFor.heightIn = v.heightIn;
    boundsFor.curveRad = v.curveRad;
    boundsFor.mount = v.mount;
    boundsFor.x = e.x;
    boundsFor.y = e.y;
    boundsFor.z = e.z;
    const b = viewBounds(v);
    bounds.set(b.minX, b.maxX, b.minY, b.maxY);
  };

  const draw = (timeSec: number, sourced: EyeSample | null) => {
    if (!params || contextLost) return;
    const goal = sourced ? sourced.eye : params.eye;
    view.widthIn = params.widthIn;
    view.heightIn = params.heightIn;
    view.curveRad = params.curveRad;
    view.mount = params.mount;
    view.revealIn = params.revealIn;
    view.eye.x = goal.x;
    view.eye.y = goal.y;
    view.eye.z = goal.z;
    syncReveal(view);
    syncBounds(view);
    // The camera rests at a fixed height above the sea and moves with the eye's offset; the display plane is
    // the camera's own frame, so the eye's z is the viewing distance rather than a world coordinate.
    const near = windowScene.mode === 'near';
    if (near) {
      // A near scene is in the display's own frame, in inches: the eye is where it is, and the scene stands flush behind the opening.
      eyeCamera.position.set(view.eye.x, view.eye.y, view.eye.z);
    } else {
      eyeCamera.position.set(view.eye.x * SCENE_UNITS_PER_INCH, Math.max(MIN_CAMERA_HEIGHT, SCENE_EYE_HEIGHT + view.eye.y * SCENE_UNITS_PER_INCH), 0);
    }
    const far = near ? FAR_ROOM : FAR_SCENE;
    eyeCamera.projectionMatrix.makePerspective(bounds.x * NEAR, bounds.y * NEAR, bounds.w * NEAR, bounds.z * NEAR, NEAR, far);
    eyeCamera.projectionMatrixInverse.copy(eyeCamera.projectionMatrix).invert();
    eyeCamera.updateMatrixWorld();
    windowScene.update(timeSec);
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(eyeScene, eyeCamera);
    // The walls are modeled in the display frame; around the camera that frame is offset by the eye.
    eye.set(view.eye.x, view.eye.y, view.eye.z);
    if (!near) revealMesh.position.copy(eyeCamera.position).sub(eye);
    renderer.clearDepth();
    renderer.render(revealScene, eyeCamera);
    renderer.setRenderTarget(null);
    size.set(params.widthIn, params.heightIn);
    pass.setUniforms(eye, size, params.curveRad, params.mount === 'vertical', bounds, pixels.set(target.width, target.height));
    // The pass writes every pixel opaque, so the canvas needs no clear first.
    renderer.render(pass.scene, pass.camera);
  };

  // The browser may take the GL context away (a GPU reset, too many contexts). Drawing stops while it is gone; the
  // renderer re-uploads its resources lazily once it is back, so the next frame only has to be asked for.
  const onContextLost = (e: Event) => { e.preventDefault(); contextLost = true; };
  const onContextRestored = () => { contextLost = false; dirty = true; };
  canvas.addEventListener('webglcontextlost', onContextLost);
  canvas.addEventListener('webglcontextrestored', onContextRestored);

  // The device takes frames at the stream's rate, which the streamhost passes in the page's address; drawing faster
  // only burns the CPU and GPU. Elsewhere (an editor preview) the page draws at the display's own rate.
  const streamHz = Math.min(60, Math.max(1, Number(new URLSearchParams(window.location.search).get('streamFps')) || 60));
  let emaDt = 16.7;
  let lastTick = 0;
  let ticks = 0;
  let sinceDraw = 0;
  let haveSourcedEye = false;
  let sourcedX = 0;
  let sourcedY = 0;
  let sourcedZ = 0;
  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    if (lastTick > 0) emaDt = emaDt * 0.9 + (now - lastTick) * 0.1;
    lastTick = now;
    if (document.hidden || contextLost) return;
    // Every n-th display frame, n fixed by the ratio of the two rates, so the steps are even instead of drifting
    // between long and short.
    ticks++;
    if (ticks < Math.max(1, Math.round(1000 / streamHz / emaDt))) return;
    ticks = 0;
    // Draw only when something moved: the eye, the settings, or the slow idle animation's own tick.
    const t = performance.now();
    const sourced = eyeSource ? eyeSource(t) : null;
    let moved = dirty;
    if (sourced) {
      const e = sourced.eye;
      if (!haveSourcedEye || Math.abs(e.x - sourcedX) + Math.abs(e.y - sourcedY) + Math.abs(e.z - sourcedZ) > EYE_EPSILON_IN) moved = true;
      haveSourcedEye = true;
      sourcedX = e.x;
      sourcedY = e.y;
      sourcedZ = e.z;
    }
    sinceDraw++;
    if (!moved && sinceDraw < IDLE_ANIMATION_EVERY) return;
    dirty = false;
    sinceDraw = 0;
    draw((t - startedAt) / 1000, sourced);
  };
  resize();
  raf = requestAnimationFrame(loop);

  return {
    setScene(next) {
      windowScene.dispose();
      windowScene = next;
      windowScene.build(worldRoot);
      pass.setLook(windowScene.look ?? DEFAULT_LOOK);
      setRevealLight(revealMaterial, windowScene.light);
      // The reveal sits at the origin for a near scene and is placed around the camera for a far one.
      revealMesh.position.set(0, 0, 0);
      revealFor.widthIn = NaN;
      dirty = true;
    },
    setParams(next) { params = next; dirty = true; },
    setEyeSource(source) { eyeSource = source; haveSourcedEye = false; dirty = true; },
    resize,
    dispose() {
      cancelAnimationFrame(raf);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      windowScene.dispose();
      revealMesh.geometry.dispose();
      revealMaterial.dispose();
      pass.dispose();
      target.dispose();
      renderer.dispose();
      // Release the GPU context now rather than at garbage collection: a panel that remounts the widget would otherwise pile up contexts.
      renderer.forceContextLoss();
    },
  };
}
