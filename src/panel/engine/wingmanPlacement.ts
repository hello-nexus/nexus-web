import { createUuid } from '../../lib/uuid';
import type { AppInstalledListing } from '../../widgets/types';
import type { PanelConfigValue, PanelLayout, PanelWidget, PanelWidgetSize } from '../types';
import { sizeToSpan } from './grid';
import { appendWidget } from './panelLayoutOps';
import type { PaginateCapacity } from './paginate';

/**
 * Sizes to try for a Wingman placement: the one Wingman asked for when the
 * widget offers it, then the widget's other sizes from smallest to largest, so
 * a nearly full dashboard still takes the widget at a size that fits.
 */
export function placementSizes(listing: Pick<AppInstalledListing, 'sizes' | 'defaultSize'>, requested: string | undefined): PanelWidgetSize[] {
  const offered = (listing.sizes && listing.sizes.length > 0 ? listing.sizes : [listing.defaultSize ?? '2x2']) as PanelWidgetSize[];
  const area = (s: PanelWidgetSize) => { const { cols, rows } = sizeToSpan(s); return cols * rows; };
  const rest = offered.filter(s => s !== requested).sort((a, b) => area(a) - area(b));
  return requested && (offered as string[]).includes(requested) ? [requested as PanelWidgetSize, ...rest] : rest;
}

/**
 * Adds `type` to a single-page layout at the first size that has a free
 * rectangle, using the dashboard's own placement. Null when no size fits, so
 * the caller leaves the layout untouched.
 */
export function planWingmanPlacement(
  layout: PanelLayout,
  type: string,
  sizes: readonly PanelWidgetSize[],
  capacity: PaginateCapacity,
  config?: (size: PanelWidgetSize) => Record<string, PanelConfigValue> | undefined,
): PanelLayout | null {
  for (const size of sizes) {
    const defaultConfig = config?.(size);
    const widget: PanelWidget = { id: createUuid(), type, size, col: 0, row: 0, ...(defaultConfig ? { config: defaultConfig } : {}) };
    const next = appendWidget(layout, widget, capacity, { singlePage: true });
    if (next !== layout) return next;
  }
  return null;
}

const CLAIM_KEY = 'nexus.wingman.placeClaims';
const MAX_CLAIMS = 20;
const handled = new Set<string>();

/**
 * True for the first window to claim a placement request. Windows and tabs of
 * one origin share localStorage, so the claim holds across them; without
 * storage only this window's memory dedupes.
 */
export function claimPlacement(requestId: string): boolean {
  if (handled.has(requestId)) return false;
  handled.add(requestId);
  try {
    const raw = window.localStorage.getItem(CLAIM_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    const claims = Array.isArray(parsed) ? parsed.filter((c): c is string => typeof c === 'string') : [];
    if (claims.includes(requestId)) return false;
    window.localStorage.setItem(CLAIM_KEY, JSON.stringify([...claims, requestId].slice(-MAX_CLAIMS)));
  } catch {
    return true;
  }
  return true;
}

export function resetPlacementClaimsForTests(): void {
  handled.clear();
  try { window.localStorage.removeItem(CLAIM_KEY); } catch { /* storage unavailable */ }
}
