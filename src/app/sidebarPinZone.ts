// Bottom edge of the zone where a dragged dashboard widget pins to the sidebar:
// the last pinned row. The More row and the DEVICES section below it are not
// pin targets. With no pinned rows the zone is the top of the scroll area.
export function pinZoneBottom(
  pinnedRowRects: readonly { bottom: number }[],
  tailRect: { top: number; bottom: number },
): number {
  if (pinnedRowRects.length === 0) return tailRect.top;
  return Math.min(Math.max(...pinnedRowRects.map(r => r.bottom)), tailRect.bottom);
}
