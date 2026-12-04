// Generous advance of one x tick character: a proportional fallback face runs wider than the 11px mono one.
const LABEL_CHAR_PX = 8;
const LABEL_GAP_PX = 12;

/** The most x ticks whose labels fit side by side across `plotWidth`, never more than `requested`. */
export function fitXTickCount(requested: number, plotWidth: number, widestLabelChars: number): number {
  if (requested <= 1) return requested;
  const slot = widestLabelChars * LABEL_CHAR_PX + LABEL_GAP_PX;
  const fits = Math.floor(plotWidth / slot) + 1;
  return Math.max(1, Math.min(requested, fits));
}
