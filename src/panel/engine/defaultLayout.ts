import type { PanelConfigValue, PanelLayout, PanelWidget, PanelWidgetSize } from '../types';
import { createUuid } from '../../lib/uuid';
import { getInstallDefaults } from '../../api/installDefaultsCache';
import { familyDefaultWidgets } from './familyDefaultLayouts';

// Synchronous accessor for the canonical surface layouts. Pulls from
// the install-defaults cache populated by `preloadInstallDefaults()` at
// bootstrap (main.tsx). When the cache hasn't filled yet - only possible
// during a sub-100ms race between bootstrap and the first hook init - we
// return an empty-widgets layout so the SPA renders something; the next
// /preferences round-trip replaces it with the persisted state anyway.
//
// Canonical values live in nexus-service/data/install-defaults.json under
// panel.layouts.{desktop,y70,phone,q60}.

function buildLayout(surface: PanelLayout['surface'], family?: string, landscape?: boolean): PanelLayout {
  const familyWidgets = familyDefaultWidgets(family, landscape);
  if (familyWidgets) {
    return {
      layoutSchemaVersion: 2,
      surface,
      pages: [{
        id: createUuid(),
        widgets: familyWidgets.map(w => ({ id: createUuid(), type: w.type, size: w.size, col: w.col, row: w.row, ...(w.config ? { config: { ...w.config } } : {}) }) satisfies PanelWidget),
      }],
    };
  }
  const defaults = getInstallDefaults();
  // Promoted monitors seed from the desktop layout - same landscape,
  // large-canvas shape (mirrors PanelLayoutDefaults in nexus-service).
  // Single-widget surfaces borrow the Q60's defaults: one tile, no pager.
  const sourceKey = surface === 'monitor'
    ? 'desktop'
    : (surface === 'lcd-round' || surface === 'lcd-square'
        || surface === 'lcd-wide')
      ? 'q60'
      : surface;
  const src = defaults?.panel.layouts[sourceKey];
  return {
    layoutSchemaVersion: src?.layoutSchemaVersion ?? 2,
    surface,
    pages: [
      {
        id: createUuid(),
        widgets: (src?.widgets ?? []).map(w => ({
          id: createUuid(),
          type: w.type,
          size: w.size as PanelWidgetSize,
          col: w.col,
          row: w.row,
          ...(w.config ? { config: w.config as Record<string, PanelConfigValue> } : {}),
        }) satisfies PanelWidget),
      },
    ],
  };
}

export const defaultLayoutForDashboard = (): PanelLayout => buildLayout('desktop');

export function defaultLayoutForSurface(surface: PanelLayout['surface'], family?: string, landscape?: boolean): PanelLayout {
  return buildLayout(surface, family, landscape);
}
