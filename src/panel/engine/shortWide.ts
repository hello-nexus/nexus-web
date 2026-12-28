// A short, wide space in zoomed CSS px: a bar panel at a large widget size.
// Every panel at its stock widget size sits at or above the height limit.
export const SHORT_WIDE_MAX_HEIGHT = 320;
export const SHORT_WIDE_MIN_ASPECT = 2;

export function isShortWide(width: number, height: number): boolean {
  return height > 0 && height < SHORT_WIDE_MAX_HEIGHT && width / height >= SHORT_WIDE_MIN_ASPECT;
}
