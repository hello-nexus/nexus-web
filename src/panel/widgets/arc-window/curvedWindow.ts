// Pixel-to-world math for the curved window. The display is a section of a cylinder that bulges toward the
// viewer; each pixel is a point on it, and the eye looks through that point into the world. The same formulas
// run in the projection shader (projectionPass.ts), so a change here must be mirrored there.

export type ArcMount = 'vertical' | 'horizontal';

/** Display geometry and eye, all in inches in the display frame: x right, y up, z toward the viewer, origin at the display center. */
export interface WindowParams {
  /** Physical size of the displayed image. */
  widthIn: number;
  heightIn: number;
  /** Total bend along the curved axis, radians. */
  curveRad: number;
  mount: ArcMount;
  /** How far the walls of the opening run back behind the display; none when zero or absent. */
  revealIn?: number;
  eye: { x: number; y: number; z: number };
}

export interface Vec3 { x: number; y: number; z: number }

/** The Arc panel's diagonal. */
export const ARC_DIAGONAL_IN = 6.25;

/** Physical size of a display with the given diagonal that shows an image of the given aspect (width over height). */
export function displaySize(diagonalIn: number, aspect: number): { widthIn: number; heightIn: number } {
  const a = aspect > 0 && Number.isFinite(aspect) ? aspect : 1;
  const heightIn = diagonalIn / Math.sqrt(1 + a * a);
  return { widthIn: heightIn * a, heightIn };
}

const FLAT_EPSILON = 1e-4;

/** The surface point behind a pixel; u and v are in [0, 1] with v pointing up. */
export function cylinderPoint(u: number, v: number, p: Pick<WindowParams, 'widthIn' | 'heightIn' | 'curveRad' | 'mount'>): Vec3 {
  const cu = u - 0.5;
  const cv = v - 0.5;
  const vertical = p.mount === 'vertical';
  const along = vertical ? cv : cu;
  const length = vertical ? p.heightIn : p.widthIn;
  const flat = Math.abs(p.curveRad) < FLAT_EPSILON;
  // The angle swept from the display center along the curved axis.
  const phi = along * p.curveRad;
  const radius = flat ? 0 : length / p.curveRad;
  const lateral = flat ? along * length : radius * Math.sin(phi);
  const depth = flat ? 0 : radius * (Math.cos(phi) - 1);
  return vertical
    ? { x: cu * p.widthIn, y: lateral, z: depth }
    : { x: lateral, y: cv * p.heightIn, z: depth };
}

/** Tangent of the view ray's angle from straight ahead (-z), per axis, for the ray from the eye through a pixel. */
export function viewTangents(u: number, v: number, p: WindowParams): { tx: number; ty: number } {
  const s = cylinderPoint(u, v, p);
  const back = p.eye.z - s.z;
  return { tx: (s.x - p.eye.x) / back, ty: (s.y - p.eye.y) / back };
}

export interface TangentBounds { minX: number; maxX: number; minY: number; maxY: number }

const BOUNDS_STEPS = 16;
const BOUNDS_MARGIN = 0.02;

/** The smallest tangent window holding every ray the display needs, so the eye camera renders no more than is seen. */
export function viewBounds(p: WindowParams): TangentBounds {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i <= BOUNDS_STEPS; i++) {
    for (let j = 0; j <= BOUNDS_STEPS; j++) {
      const { tx, ty } = viewTangents(i / BOUNDS_STEPS, j / BOUNDS_STEPS, p);
      minX = Math.min(minX, tx); maxX = Math.max(maxX, tx);
      minY = Math.min(minY, ty); maxY = Math.max(maxY, ty);
    }
  }
  const padX = Math.max(maxX - minX, 1e-3) * BOUNDS_MARGIN;
  const padY = Math.max(maxY - minY, 1e-3) * BOUNDS_MARGIN;
  return { minX: minX - padX, maxX: maxX + padX, minY: minY - padY, maxY: maxY + padY };
}

/** Where a pixel's ray lands in the eye camera's image, as texture coordinates in [0, 1]. */
export function eyeImageCoord(u: number, v: number, p: WindowParams, bounds: TangentBounds): { s: number; t: number } {
  const { tx, ty } = viewTangents(u, v, p);
  return { s: (tx - bounds.minX) / (bounds.maxX - bounds.minX), t: (ty - bounds.minY) / (bounds.maxY - bounds.minY) };
}
