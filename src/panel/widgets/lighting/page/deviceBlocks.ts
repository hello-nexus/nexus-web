import type { LightingDevice } from '../../../../api/lighting';
import { isLianLiHubId } from '../../../../api/lianli';

// Smart-light brands, in display order, keyed by the device-id prefix the
// service routes on (e.g. "hue:<bridge>:<rid>"). Brand labels are proper nouns
// - intentionally not localized. Add a brand here when its driver ships.
const SMART_BRANDS: ReadonlyArray<readonly [prefix: string, label: string]> = [
  ['hue:', 'Philips Hue'],
  ['nanoleaf:', 'Nanoleaf'],
  ['wled:', 'WLED'],
  ['lifx:', 'LIFX'],
  ['govee:', 'Govee'],
  ['twinkly:', 'Twinkly'],
  ['wiz:', 'WiZ'],
  ['yeelight:', 'Yeelight'],
  ['elgato:', 'Elgato'],
];

function brandKeyFor(id: string): string | null {
  for (const [prefix] of SMART_BRANDS) if (id.startsWith(prefix)) return prefix;
  return null; // native PC RGB (OpenRGB / NP50 / CNVS / keeb / …)
}
function brandLabel(prefix: string): string {
  return SMART_BRANDS.find(([p]) => p === prefix)?.[1] ?? prefix;
}

/** One rail row: a card, or one device's zones stacked under its name. */
export type ZoneBlock =
  | { kind: 'single'; device: LightingDevice }
  | {
      kind: 'split';
      /** 'mb:<deviceId>'. For a device whose zones are its whole parent run
       *  (the keeb) this is the key its group form carried, so a user group
       *  holding it keeps it. */
      groupKey: string;
      /** The device the zones name: the keeb hub, or a board port. */
      deviceId: string;
      /** Header text: the device's custom name once renamed, else its shared
       *  name prefix past the enclosing group's label. */
      label: string;
      /** The zones' shared hardware-name prefix, stripped off each zone. */
      stripLabel: string;
      devices: LightingDevice[];
    };

export type DeviceBlock =
  | ZoneBlock
  | {
      kind: 'group';
      groupKey: string;
      /** Header text: the group's custom name once renamed, else the hardware one. */
      label: string;
      /** The hardware name always, so a renamed group still strips the prefix off its children. */
      stripLabel: string;
      /** Rename target, absent on brand groups (a brand label belongs to no device). */
      parentDeviceId?: string;
      isBrand: boolean;
      isSmartHub: boolean;
      /** Every card, in row order. */
      devices: LightingDevice[];
      /** The group's rows: a port with one product on it is a card, a port
       *  with a chain on it is a split. */
      blocks: ZoneBlock[];
    };

/** localStorage key of the collapsed device-group keys. */
export const COLLAPSED_GROUPS_KEY = 'lighting.collapsedDeviceGroups';

/** A device the engine does not drive: set on its device page, behind a Lian Li hub run from firmware, or playing a stored animation. */
export function deviceFirmwareControlled(d: LightingDevice, lianLiFirmwareHubs?: ReadonlySet<string>, firmwareDeviceIds?: ReadonlySet<string>): boolean {
  return d.devicePageReason !== undefined
    || (d.parentDeviceId !== undefined && !!lianLiFirmwareHubs?.has(d.parentDeviceId))
    || (d.deviceId !== undefined && !!firmwareDeviceIds?.has(d.deviceId));
}

/** Every key a collapsible rail group goes by: hardware and brand groups, then the user's. */
export function deviceGroupKeys(devices: LightingDevice[], userGroups: readonly { id: string }[]): string[] {
  const hardware = buildDeviceBlocks(devices).flatMap(b => (b.kind === 'group' ? [b.groupKey] : []));
  return [...hardware, ...userGroups.map(g => g.id)];
}

/** The id a block goes by in a sortable list and in a user group's member list. */
export function blockKey(b: DeviceBlock): string {
  return b.kind === 'single' ? b.device.id : b.groupKey;
}

/**
 * One ordered list of blocks: a single card, a split card (one device's zones),
 * a parent-device group (a motherboard's ports, a hub's ports), or a
 * smart-light brand group. Each block is positioned by the first occurrence of
 * one of its members in the incoming device order, so groups and singles
 * interleave in that order and any block reorders the same way a card does.
 *
 * Shared so the device rail and the immersive Static picker group identically.
 *
 * `shape` is the same build over the unfiltered list. Passed while a search
 * narrows `devices`, it keeps every split and group in the form it has there,
 * so a lone matching zone keeps the row id its user group stores.
 */
export function buildDeviceBlocks(devices: LightingDevice[], shape?: readonly DeviceBlock[]): DeviceBlock[] {
  const shapeSplits = new Map<string, Extract<ZoneBlock, { kind: 'split' }>>();
  const shapeGroups = new Set<string>();
  for (const s of shape ?? []) {
    if (s.kind === 'group') shapeGroups.add(s.groupKey);
    for (const z of s.kind === 'group' ? s.blocks : [s]) {
      if (z.kind === 'split') shapeSplits.set(z.deviceId, z);
    }
  }
  const blocks: DeviceBlock[] = [];
  const groupIndex = new Map<string, number>();
  const addToGroup = (key: string, make: () => Extract<DeviceBlock, { kind: 'group' }>, d: LightingDevice) => {
    const existing = groupIndex.get(key);
    if (existing != null) {
      const g = blocks[existing];
      if (g.kind === 'group') g.devices.push(d);
    } else {
      groupIndex.set(key, blocks.length);
      blocks.push(make());
    }
  };
  for (const d of devices) {
    const brand = brandKeyFor(d.id);
    if (brand) {
      const key = 'brand:' + brand;
      const brandName = brandLabel(brand);
      addToGroup(key, () => ({ kind: 'group', groupKey: key, label: brandName, stripLabel: brandName, isBrand: true, isSmartHub: false, devices: [d], blocks: [] }), d);
    } else if (d.parentDeviceId && d.zoneIndex != null) {
      const parentId = d.parentDeviceId;
      const key = 'mb:' + parentId;
      addToGroup(key, () => ({
        kind: 'group',
        groupKey: key,
        label: d.parentName ?? deriveParentName(d),
        stripLabel: deriveParentName(d),
        parentDeviceId: parentId,
        isBrand: false,
        isSmartHub: parentId.startsWith('smarthub:'),
        devices: [d],
        blocks: [],
      }), d);
    } else {
      blocks.push({ kind: 'single', device: d });
    }
  }

  // A group's rows are its devices, each a card or a split. A parent-device
  // group with a single row (a keeb: keys + underglow are one device) is that
  // row on its own, not a one-child category. Brand, smart-hub and Lian Li hub
  // groups keep their header even at one member: it carries the brand name, or
  // the hub's own name, whole-hub power / Nexus Control and its notice, which a
  // card can't.
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (b.kind !== 'group') continue;
    b.blocks = zoneBlocksOf(b.devices, shapeSplits);
    b.devices = b.blocks.flatMap(z => z.kind === 'single' ? [z.device] : z.devices);
    // A device rename lands as deviceName; a service before that field names a
    // standalone device (the keeb) through its parent rename instead.
    if (!b.isBrand && !b.isSmartHub && !keepsHubHeader(b.parentDeviceId) && b.blocks.length === 1 && !shapeGroups.has(b.groupKey)) {
      const only = b.blocks[0];
      blocks[i] = only.kind === 'split'
        ? { ...only, label: only.devices[0].deviceName ?? only.devices[0].parentName ?? only.stripLabel }
        : only;
    } else {
      for (const z of b.blocks) {
        if (z.kind === 'split') z.label = z.devices[0].deviceName ?? stripParentPrefix(z.stripLabel, b.stripLabel);
      }
    }
  }
  return blocks;
}

// Lian Li's wired Uni Hub and wireless controller are one hub each, whatever
// is plugged into them.
function keepsHubHeader(parentDeviceId: string | undefined): boolean {
  return isLianLiHubId(parentDeviceId) || parentDeviceId === 'lianli-wireless';
}

// Cards that name the same device (deviceId) are its zones and stack; a card
// alone on its device stays a card. That is what tells a board port with a
// fan chain on it from a port with one product: both hang off the board.
// A service that sends no deviceId gets one card per row, as before.
function zoneBlocksOf(devices: LightingDevice[], shapeSplits?: ReadonlyMap<string, Extract<ZoneBlock, { kind: 'split' }>>): ZoneBlock[] {
  const byDevice = new Map<string, LightingDevice[]>();
  for (const d of devices) {
    const key = d.deviceId || d.id;
    const bucket = byDevice.get(key);
    if (bucket) bucket.push(d);
    else byDevice.set(key, [d]);
  }
  return [...byDevice].map(([deviceId, members]) => {
    const full = shapeSplits?.get(deviceId);
    if (members.length === 1 && !full) return { kind: 'single', device: members[0] };
    if (full) return { ...full, devices: members };
    const stripLabel = commonNamePrefix(members) || deriveParentName(members[0]);
    return { kind: 'split', groupKey: 'mb:' + deviceId, deviceId, label: stripLabel, stripLabel, devices: members };
  });
}

// The " - "-delimited prefix every zone's hardware name shares ("B850I - ARGB_V2_2"
// under "B850I - ARGB_V2_2 - QX Fan 1"), capped so each zone keeps at least its
// own last segment. Hardware names, not shown ones: a renamed zone would break
// the run.
export function commonNamePrefix(zones: LightingDevice[]): string {
  const parts = zones.map(z => (z.originalName ?? z.name).split(' - '));
  const max = Math.min(...parts.map(p => p.length)) - 1;
  const shared: string[] = [];
  for (let i = 0; i < max; i++) {
    const seg = parts[0][i];
    if (!parts.every(p => p[i] === seg)) break;
    shared.push(seg);
  }
  return shared.join(' - ');
}

// Zone names come in as "{Motherboard Name} - {Zone Name}". The parent header
// only needs the motherboard part. Fall back to the zone name if the service
// didn't use the separator convention.
// Reads the hardware name, not the shown one: a renamed zone carries a name
// the user wrote for that strip alone, and deriving the group header from it
// would relabel the whole motherboard.
function deriveParentName(zone: LightingDevice): string {
  const hardwareName = zone.originalName ?? zone.name;
  const dash = hardwareName.indexOf(' - ');
  if (dash > 0) return hardwareName.slice(0, dash);
  return hardwareName;
}

// Strip the parent name (plus a separator) off the front of a child zone's
// name so the child card shows just the zone-specific part.
export function stripParentPrefix(name: string, parentName: string): string {
  if (!parentName) return name;
  for (const sep of [' - ', ': ', ' ']) {
    const prefix = parentName + sep;
    if (name.startsWith(prefix)) {
      const rest = name.slice(prefix.length).trim();
      if (rest) return rest;
    }
  }
  return name;
}

/**
 * Keep the zones of one device adjacent and in the order that device reports
 * them, without disturbing where devices sit relative to each other.
 *
 * The saved drag order is a flat list of card ids, so once a chain's zones are
 * in it they stay pinned to those positions - reordering the chain in the LED
 * map editor moves the products between zone ids and the page would not
 * follow. A device's own zone order is not the user's to drag on this page;
 * it is the chain.
 */
export function sortZonesWithinDevice(devices: LightingDevice[]): LightingDevice[] {
  const owner = (d: LightingDevice) => d.deviceId || d.id;
  const members = new Map<string, LightingDevice[]>();
  for (const d of devices) {
    const key = owner(d);
    const list = members.get(key);
    if (list) list.push(d);
    else members.set(key, [d]);
  }
  // Only a device with several cards has an internal order to restore.
  let reordered = false;
  for (const list of members.values()) {
    if (list.length < 2) continue;
    reordered = true;
    list.sort((a, b) => (a.zoneIndex ?? 0) - (b.zoneIndex ?? 0));
  }
  if (!reordered) return devices;
  const out: LightingDevice[] = [];
  const emitted = new Set<string>();
  for (const d of devices) {
    const key = owner(d);
    if (emitted.has(key)) continue;
    emitted.add(key);
    out.push(...(members.get(key) ?? []));
  }
  return out;
}
