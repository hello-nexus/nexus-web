import { sizeToSpan } from '../engine/grid';
import type { PanelWidget, PanelWidgetSize } from '../types';

/**
 * Lays tiles out in the order given, left to right: a tile that does not fit in what is left of the row starts the
 * next one below the tallest tile so far. Nothing back-fills a gap and no size moves, so the list reads in its own order.
 */
export function flowTiles(tiles: readonly { type: string; size: PanelWidgetSize }[], columns: number): PanelWidget[] {
  let col = 0;
  let row = 0;
  let bottom = 0;
  return tiles.map(({ type, size }) => {
    const span = sizeToSpan(size);
    if (col > 0 && col + span.cols > columns) {
      col = 0;
      row = bottom;
    }
    const placed: PanelWidget = { id: type, type, size, col, row };
    col += span.cols;
    bottom = Math.max(bottom, row + span.rows);
    return placed;
  });
}
