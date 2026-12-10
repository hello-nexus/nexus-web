import type { SystemSpecs } from '../../../../hooks/useSystemSpecs';
import type { ReportSpecs } from '../../../../reportViewer/payload';

const MAC_ADDRESS = /\b(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}\b/gi;
const IPV4 = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;
const WINDOWS_PATH = /\b[a-z]:\\\S*/gi;
const HOME_PATH = /\/(?:Users|home)\/\S*/g;

/** A display string with anything shaped like a MAC or IP address, a file path or the PC name removed. */
export function scrub(value: string, hostname: string): string {
  let out = value.replace(MAC_ADDRESS, '').replace(IPV4, '').replace(WINDOWS_PATH, '').replace(HOME_PATH, '');
  const name = hostname.trim();
  if (name.length >= 3) out = out.replace(new RegExp(`(?<![\\w-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'gi'), '');
  return out.replace(/\s+/g, ' ').trim();
}

const list = (joined: string, hostname: string) => joined.split(' + ').map(part => scrub(part, hostname)).filter(part => part.length > 0);

/**
 * The parts shown on a report, from the service's /system/specs. Only the hardware fields are taken, so the
 * PC name, sound and network cards, serials and hardware ids never leave the machine; what is taken is scrubbed
 * of anything shaped like a MAC or IP address, a file path or the PC name. Null when nothing usable remains.
 */
export function reportSpecsFrom(raw: SystemSpecs | null): ReportSpecs | null {
  if (!raw) return null;
  const host = raw.pcName ?? '';
  const specs: ReportSpecs = {
    cpu: scrub(raw.processor ?? '', host),
    gpus: list(raw.graphicsCard ?? '', host),
    memory: scrub(raw.memory ?? '', host),
    motherboard: scrub(raw.motherboard ?? '', host),
    drives: list(raw.storage ?? '', host),
    os: scrub(raw.osBuild ?? '', host),
  };
  const empty = !specs.cpu && specs.gpus.length === 0 && !specs.memory && !specs.motherboard && specs.drives.length === 0 && !specs.os;
  return empty ? null : specs;
}
