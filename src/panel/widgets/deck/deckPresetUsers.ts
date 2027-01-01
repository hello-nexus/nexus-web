import { getDeckInstances } from '../../../api/deck';
import { getStreamDecks } from '../../../api/streamdeck';
import { fetchPanelDevices } from '../../../api/panel';
import { fetchPreferences } from '../../../api/profiles';
import type { PanelLayout } from '../../types';

const WIDGET_PREFIX = 'widget:';

function holdsWidget(layout: PanelLayout | undefined, widgetId: string): boolean {
  if (!layout) return false;
  if (layout.docked?.id === widgetId) return true;
  return (layout.pages ?? []).some(page => (page.widgets ?? []).some(w => w.id === widgetId));
}

/**
 * The decks and Deck widgets other than `selfInstanceId` that show `presetId`:
 * `count` of them and their distinct `names`. A widget row no layout holds any
 * more (a removed widget) is left out of both.
 */
export async function findOtherDeckPresetUsage(presetId: string, selfInstanceId: string, dashboardName: string): Promise<{ count: number; names: string[] }> {
  const instances = await getDeckInstances();
  const others = Object.entries(instances)
    .filter(([id, inst]) => id !== selfInstanceId && inst.activePresetId === presetId)
    .map(([id]) => id);
  if (others.length === 0) return { count: 0, names: [] };

  const needsLayouts = others.some(id => id.startsWith(WIDGET_PREFIX));
  const [decks, prefs, panels] = await Promise.all([
    others.some(id => !id.startsWith(WIDGET_PREFIX)) ? getStreamDecks() : Promise.resolve([]),
    needsLayouts ? fetchPreferences() : Promise.resolve(null),
    needsLayouts ? fetchPanelDevices() : Promise.resolve(null),
  ]);

  let count = 0;
  const names: string[] = [];
  for (const id of others) {
    let name: string | undefined;
    if (id.startsWith(WIDGET_PREFIX)) {
      const widgetId = id.slice(WIDGET_PREFIX.length);
      if (holdsWidget(prefs?.panel?.dashboardLayout, widgetId)) {
        name = dashboardName;
      } else {
        const panel = panels?.devices.find(r => holdsWidget(r.layout, widgetId) || holdsWidget(r.portraitLayout, widgetId));
        name = panel ? panel.displayName || panel.id : undefined;
      }
    } else {
      name = decks.find(d => d.instanceId === id)?.name;
    }
    if (!name) continue;
    count++;
    if (!names.includes(name)) names.push(name);
  }
  return { count, names };
}

/** Distinct names of the decks and Deck widgets other than `selfInstanceId` that show `presetId`. */
export async function findOtherDeckPresetUsers(presetId: string, selfInstanceId: string, dashboardName: string): Promise<string[]> {
  return (await findOtherDeckPresetUsage(presetId, selfInstanceId, dashboardName)).names;
}
