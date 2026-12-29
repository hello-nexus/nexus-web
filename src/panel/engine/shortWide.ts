// A short, wide space in zoomed CSS px: a bar panel at a large widget size.
// Every panel at its stock widget size sits at or above the height limit.
export const SHORT_WIDE_MAX_HEIGHT = 320;
export const SHORT_WIDE_MIN_ASPECT = 2;
// The widget grid must be a strip this many times as wide as tall, which the E87's 6x2 and 8x3 and the 4x2 LCD tiles are not.
export const SHORT_WIDE_MIN_GRID_RATIO = 4;

export interface ShortWideGrid { columns: number; rows: number; }

// `grid` is the widget grid at the widget size the user picked, so changing the size re-decides it.
export function isShortWide(width: number, height: number, grid: ShortWideGrid | undefined): boolean {
  return height > 0 && height < SHORT_WIDE_MAX_HEIGHT && width / height >= SHORT_WIDE_MIN_ASPECT
    && !!grid && grid.rows > 0 && grid.columns >= SHORT_WIDE_MIN_GRID_RATIO * grid.rows;
}
