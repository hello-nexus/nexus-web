import type { Color, Scene, Vector3 } from 'three';

/** Grading the projection pass applies to a scene's image. */
export interface SceneLook {
  exposure: number;
  /** True runs the HDR image through a filmic curve; false takes it as it is. */
  filmic: boolean;
}

/** Light the outside world casts into the window, in the scene's own HDR linear units. */
export interface SceneLight {
  /** Unit vector from the eye toward the sun. */
  sunDir: Vector3;
  sunColor: Color;
  /** Soft light from above. */
  skyColor: Color;
  /** Light thrown back up from the ground or water. */
  bounceColor: Color;
}

/**
 * What the curved window looks out onto. A scene builds itself into the engine's scene graph and animates by
 * time; it knows nothing about the display, the eye or the projection. The eye camera sits in the scene's own
 * world, looking toward -z with y up, so a scene only decides what the world holds.
 */
export interface WindowScene {
  /** How the picture is graded for the display; a scene of photographs is already display-referred and wants none of the filmic curve. */
  readonly look?: SceneLook;
  /** The light of the world outside, which the window's reveal borrows so its walls belong to the same evening. */
  readonly light: SceneLight;
  /** Adds the scene's objects to the graph. Called once. */
  build(scene: Scene): void;
  /** Advances the animation to `timeSec`, seconds since the window started. */
  update(timeSec: number): void;
  /** Frees what `build` allocated. */
  dispose(): void;
}

/** Where the eye camera rests, in the scene's own units, before the viewer's offset. */
export const SCENE_EYE_HEIGHT = 6;
/** Scene units per inch of eye movement in front of the display. */
export const SCENE_UNITS_PER_INCH = 0.5;
