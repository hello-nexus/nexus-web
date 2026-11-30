import type { FanBinding } from '../../../lib/cooling/caseLayout';
import type { FanDirection } from '../../../lib/cooling/pressureModel';
import type { DeviceGroup } from '../../../lib/deviceGroups';

const groupKey = (g: DeviceGroup) => JSON.stringify([g.id, g.name, g.members, g.after ?? null, g.parent ?? null]);

/** Whether two group lists read the same. The service echo drops null fields and reorders keys, so a plain JSON compare of a stored list against its echo fails; member order is meaningful. */
export const sameGroups = (a: readonly DeviceGroup[], b: readonly DeviceGroup[]) => (
  a.length === b.length && a.every((g, i) => groupKey(g) === groupKey(b[i]))
);

interface SlotState { directions: Record<string, FanDirection>; bindings: FanBinding[] }

/** `current` with only `keys` taken from `want`: those slots' direction overrides and which device drives them. Every other slot stays as it is. */
export function restoreSlots(current: SlotState, want: SlotState, keys: readonly string[]): SlotState {
  const touched = new Set(keys);
  const directions = { ...current.directions };
  for (const key of touched) {
    if (key in want.directions) directions[key] = want.directions[key];
    else delete directions[key];
  }
  const bindings = current.bindings
    .map(b => ({ ...b, slotKeys: b.slotKeys.filter(k => !touched.has(k)) }))
    .filter((b, i) => b.slotKeys.length > 0 || current.bindings[i].slotKeys.length === 0);
  for (const wb of want.bindings) {
    const mine = wb.slotKeys.filter(k => touched.has(k));
    if (mine.length === 0) continue;
    const into = bindings.find(b => b.channelId === wb.channelId);
    if (into) into.slotKeys = [...new Set([...into.slotKeys, ...mine])];
    else bindings.push({ channelId: wb.channelId, slotKeys: mine });
  }
  return { directions, bindings };
}
