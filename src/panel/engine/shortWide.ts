// A short, wide space in zoomed CSS px: a bar panel at a large widget size.
// Every panel at its stock widget size sits at or above the height limit.
export const SHORT_WIDE_MAX_HEIGHT = 320;
export const SHORT_WIDE_MIN_ASPECT = 2;
// Wide layouts apply only on a widget grid at least this many times as wide as tall.
export const SHORT_WIDE_MIN_GRID_RATIO = 4;

export interface ShortWideGrid { columns: number; rows: number; }

// `grid` is the widget grid at the widget size the user picked.
export function isShortWide(width: number, height: number, grid: ShortWideGrid | undefined): boolean {
  return height > 0 && height < SHORT_WIDE_MAX_HEIGHT && width / height >= SHORT_WIDE_MIN_ASPECT
    && !!grid && grid.rows > 0 && grid.columns >= SHORT_WIDE_MIN_GRID_RATIO * grid.rows;
}
