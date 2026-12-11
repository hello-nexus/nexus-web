import { HalfFloatType, LinearFilter, Mesh, PerspectiveCamera, Scene, Vector2, Vector3, Vector4, WebGLRenderTarget, WebGLRenderer } from 'three';
import { viewBounds, type WindowParams } from './curvedWindow';
import { createProjectionPass } from './projectionPass';
import { createRevealMaterial, setRevealLight } from './revealMaterial';
import { revealGeometry } from './revealGeometry';
import { createPlantMaterial, plantGeometry, setPlantLight } from './sillPlant';
import { SCENE_EYE_HEIGHT, SCENE_UNITS_PER_INCH, type WindowScene } from './windowScene';

// The panel streams at 30 Hz, so drawing faster only burns the GPU.
const FRAME_MS = 1000 / 30;
const NEAR = 1;
const FAR = 100000;
const MSAA_SAMPLES = 4;
// The camera never goes below the water, however far the eye is led down.
const MIN_CAMERA_HEIGHT = 1.5;

export interface ArcWindowRenderer {
  /** `eyeSmoothMs` eases the drawn eye toward the params' eye; zero follows it exactly. */
  setParams(params: WindowParams, eyeSmoothMs?: number): void;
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
  let windowScene = initialScene;
  windowScene.build(eyeScene);
  // The reveal is drawn after the world with a cleared depth buffer: it always stands between the eye and the world.
  const revealScene = new Scene();
  const revealMaterial = createRevealMaterial(windowScene.light);
  const revealMesh = new Mesh(undefined, revealMaterial);
  revealMesh.frustumCulled = false;
  const plantMaterial = createPlantMaterial(windowScene.light);
  const plantMesh = new Mesh(undefined, plantMaterial);
  plantMesh.frustumCulled = false;
  revealScene.add(revealMesh, plantMesh);
  let revealKey = '';
  const eyeCamera = new PerspectiveCamera(60, 1, NEAR, FAR);
  const target = new WebGLRenderTarget(2, 2, { type: HalfFloatType, samples: MSAA_SAMPLES, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: true });
  const pass = createProjectionPass();
  pass.setImage(target.texture);
  pass.setLook(windowScene.look ?? { exposure: 0.72, filmic: true });

  renderer.autoClear = false;
  let params: WindowParams | null = null;
  let smoothMs = 0;
  let drawnEye: Vector3 | null = null;
  let lastDraw = 0;
  let raf = 0;
  let last = 0;
  const startedAt = performance.now();
  const eye = new Vector3();
  const size = new Vector2();
  const bounds = new Vector4();

  const resize = () => {
    // The box as drawn on screen, not its layout size: a panel scales its tiles by a transform, and rendering at the
    // layout size would then be stretched blurry across the display.
    const box = canvas.getBoundingClientRect();
    const w = Math.max(2, Math.round(box.width));
    const h = Math.max(2, Math.round(box.height));
    renderer.setSize(w, h, false);
    const px = renderer.getPixelRatio();
    target.setSize(Math.round(w * px), Math.round(h * px));
  };

  const draw = (timeSec: number) => {
    if (!params) return;
    // Ease the drawn eye toward the target; a first frame, or no smoothing, lands on it at once.
    const dtMs = lastDraw ? Math.min(250, Math.max(0, (timeSec - lastDraw) * 1000)) : 0;
    lastDraw = timeSec;
    const goal = params.eye;
    if (!drawnEye || smoothMs <= 0) drawnEye = new Vector3(goal.x, goal.y, goal.z);
    else drawnEye.lerp(new Vector3(goal.x, goal.y, goal.z), 1 - Math.exp(-dtMs / smoothMs));
    const view: WindowParams = { ...params, eye: { x: drawnEye.x, y: drawnEye.y, z: drawnEye.z } };
    const b = viewBounds(view);
    // The camera rests at a fixed height above the sea and moves with the eye's offset; the display plane is
    // the camera's own frame, so the eye's z is the viewing distance rather than a world coordinate.
    eyeCamera.position.set(view.eye.x * SCENE_UNITS_PER_INCH, Math.max(MIN_CAMERA_HEIGHT, SCENE_EYE_HEIGHT + view.eye.y * SCENE_UNITS_PER_INCH), 0);
    eyeCamera.projectionMatrix.makePerspective(b.minX * NEAR, b.maxX * NEAR, b.maxY * NEAR, b.minY * NEAR, NEAR, FAR);
    eyeCamera.projectionMatrixInverse.copy(eyeCamera.projectionMatrix).invert();
    eyeCamera.updateMatrixWorld();
    windowScene.update(timeSec);
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(eyeScene, eyeCamera);
    const reveal = params.revealIn ?? 0;
    revealMesh.visible = reveal > 0;
    if (reveal > 0) {
      const key = `${params.widthIn}|${params.heightIn}|${params.curveRad}|${params.mount}|${reveal}`;
      if (key !== revealKey) {
        revealKey = key;
        revealMesh.geometry.dispose();
        revealMesh.geometry = revealGeometry(params, reveal);
        plantMesh.geometry.dispose();
        plantMesh.geometry = plantGeometry(params, reveal);
        revealMaterial.uniforms.uDepthIn.value = reveal;
      }
      // The walls are modeled in the display frame; around the camera that frame is offset by the eye.
      revealMesh.position.copy(eyeCamera.position).sub(eye.set(view.eye.x, view.eye.y, view.eye.z));
      plantMesh.position.copy(revealMesh.position);
      renderer.clearDepth();
      renderer.render(revealScene, eyeCamera);
    }
    renderer.setRenderTarget(null);
    eye.set(view.eye.x, view.eye.y, view.eye.z);
    size.set(params.widthIn, params.heightIn);
    bounds.set(b.minX, b.maxX, b.minY, b.maxY);
    pass.setUniforms(eye, size, params.curveRad, params.mount === 'vertical', bounds);
    renderer.clear();
    renderer.render(pass.scene, pass.camera);
  };

  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    if (document.hidden || now - last < FRAME_MS - 1) return;
    last = now;
    draw((performance.now() - startedAt) / 1000);
  };
  resize();
  raf = requestAnimationFrame(loop);

  return {
    setScene(next) {
      windowScene.dispose();
      windowScene = next;
      windowScene.build(eyeScene);
      pass.setLook(windowScene.look ?? { exposure: 0.72, filmic: true });
      setRevealLight(revealMaterial, windowScene.light);
      setPlantLight(plantMaterial, windowScene.light);
    },
    setParams(next, eyeSmoothMs = 0) { params = next; smoothMs = eyeSmoothMs; },
    resize,
    renderAt: draw,
    dispose() {
      cancelAnimationFrame(raf);
      windowScene.dispose();
      revealMesh.geometry.dispose();
      revealMaterial.dispose();
      plantMesh.geometry.dispose();
      plantMaterial.dispose();
      pass.dispose();
      target.dispose();
      renderer.dispose();
    },
  };
}
