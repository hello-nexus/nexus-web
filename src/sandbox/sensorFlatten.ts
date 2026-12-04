// Flatten a monitoring frame into the flat `family.host.sensor` readings that
// SDK widget workers subscribe to via nexus.sensors.

import type { MonitoringFrame } from '../types/monitoringFrame';

export interface FlatReading {
  id: string;
  name: string;
  type: string;
  units: string;
  value: number;
  formatted: string;
  parentId: string;
  parentName: string;
  timestamp: number;
}

export function normaliseId(family: string, raw: string): string {
  const cleaned = raw.toLowerCase()
    .replace(/^[/.]+/, '')
    .replace(/[/\\:\s]+/g, '.')
    .replace(/[^a-z0-9.\-_]+/g, '-')
    .replace(/\.+/g, '.');
  if (cleaned.length === 0) return family;
  if (cleaned.startsWith(family + '.') || cleaned === family) return cleaned;
  return `${family}.${cleaned}`;
}

/** Longest sensor glob honoured; a worker-supplied pattern runs against every reading on every frame. */
const SENSOR_GLOB_MAX = 128;

/**
 * Sensor grant / subscription glob, case-insensitive: `*` matches any run of
 * characters, everything else is literal. A two-pointer walk, not a RegExp:
 * a regex built from a worker's pattern can backtrack for minutes per test.
 */
export function sensorGlobMatch(pattern: string, id: string): boolean {
  if (pattern.length > SENSOR_GLOB_MAX) return false;
  const p = pattern.toLowerCase();
  const t = id.toLowerCase();
  let pi = 0;
  let ti = 0;
  let star = -1;
  let mark = 0;
  while (ti < t.length) {
    if (pi < p.length && p[pi] !== '*' && p[pi] === t[ti]) { pi++; ti++; }
    else if (pi < p.length && p[pi] === '*') { star = pi++; mark = ti; }
    else if (star !== -1) { pi = star + 1; ti = ++mark; }
    else return false;
  }
  while (pi < p.length && p[pi] === '*') pi++;
  return pi === p.length;
}

/** Apps see the busiest processes only, by rank, so an id stays valid as the set changes. */
export const TOP_PROCESSES = 10;

/** Adapter and process names are machine data, so they are slugged into the id charset. */
const slug = (raw: string): string => raw.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'unnamed';

function formatRate(bytesPerSec: number): string {
  const units = ['B/s', 'KB/s', 'MB/s', 'GB/s'];
  let v = bytesPerSec;
  let u = 0;
  while (v >= 1024 && u < units.length - 1) { v /= 1024; u++; }
  return `${u === 0 ? Math.round(v) : v.toFixed(1)} ${units[u]}`;
}

function flattenNetwork(frame: MonitoringFrame, now: number, out: FlatReading[]): void {
  const entries = frame.network?.entries;
  if (!entries) return;
  let totalIn = 0;
  let totalOut = 0;
  const push = (id: string, name: string, parentId: string, parentName: string, value: number) => {
    out.push({ id, name, type: 'Throughput', units: 'B/s', value, formatted: formatRate(value), parentId, parentName, timestamp: now });
  };
  for (const e of entries) {
    const rateIn = Number.isFinite(e.rateIn) ? e.rateIn : 0;
    const rateOut = Number.isFinite(e.rateOut) ? e.rateOut : 0;
    totalIn += rateIn;
    totalOut += rateOut;
    const parentId = `network.${slug(e.name)}`;
    push(`${parentId}.down`, `${e.name} download`, parentId, e.name, rateIn);
    push(`${parentId}.up`, `${e.name} upload`, parentId, e.name, rateOut);
  }
  push('network.total.down', 'Total download', 'network.total', 'Network', totalIn);
  push('network.total.up', 'Total upload', 'network.total', 'Network', totalOut);
}

function flattenProcesses(frame: MonitoringFrame, now: number, out: FlatReading[]): void {
  const procs = frame.processes;
  if (!procs) return;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const byName = new Map<string, { cpu: number; mem: number }>();
  for (const p of procs.processes ?? []) {
    const cur = byName.get(p.name) ?? { cpu: 0, mem: 0 };
    cur.cpu += num(p.cpuPercent);
    cur.mem += num(p.memoryMb);
    byName.set(p.name, cur);
  }
  const top = [...byName.entries()].sort((a, b) => b[1].cpu - a[1].cpu).slice(0, TOP_PROCESSES);
  const pct = (v: number) => `${v.toFixed(1)}%`;
  const mb = (v: number) => (v >= 1024 ? `${(v / 1024).toFixed(1)} GB` : `${Math.round(v)} MB`);
  top.forEach(([name, v], i) => {
    const parentId = `process.${i + 1}`;
    out.push({ id: `${parentId}.cpu`, name: `${name} CPU`, type: 'Load', units: '%', value: v.cpu, formatted: pct(v.cpu), parentId, parentName: name, timestamp: now });
    out.push({ id: `${parentId}.memory`, name: `${name} memory`, type: 'Data', units: 'MB', value: v.mem, formatted: mb(v.mem), parentId, parentName: name, timestamp: now });
  });
  out.push({ id: 'process.total.cpu', name: 'Total process CPU', type: 'Load', units: '%', value: num(procs.totalCpu), formatted: pct(num(procs.totalCpu)), parentId: 'process.total', parentName: 'Processes', timestamp: now });
  out.push({ id: 'process.total.memory', name: 'Total process memory', type: 'Load', units: '%', value: num(procs.totalMemoryPercent), formatted: pct(num(procs.totalMemoryPercent)), parentId: 'process.total', parentName: 'Processes', timestamp: now });
}

export function flattenFrameForWorker(frame: MonitoringFrame): FlatReading[] {
  const out: FlatReading[] = [];
  const now = Date.now();
  const push = (
    family: string,
    c: { id?: string; name?: string; sensors?: Array<{ id: string; name?: string; type?: string; units?: string; value?: number; formatted?: string }> } | null | undefined,
  ) => {
    if (!c) return;
    const parentId = normaliseId(family, c.id ?? family);
    for (const s of c.sensors ?? []) {
      out.push({
        id: normaliseId(family, s.id),
        name: s.name ?? '',
        type: s.type ?? '',
        units: s.units ?? '',
        value: typeof s.value === 'number' ? s.value : 0,
        formatted: s.formatted ?? String(s.value ?? ''),
        parentId,
        parentName: c.name ?? '',
        timestamp: now,
      });
    }
  };
  push('cpu', frame.cpu);
  if (frame.gpu) for (const g of frame.gpu) push('gpu', g);
  push('memory', frame.memory);
  push('motherboard', frame.motherboard);
  if (frame.storage) for (const drive of Object.values(frame.storage)) push('storage', drive);
  flattenNetwork(frame, now, out);
  flattenProcesses(frame, now, out);
  return out;
}

/**
 * The readings an app can pick from: those matching `filter` (when set) and at
 * least one `grants` glob, sorted by id. Mirrors the host's delivery rule.
 */
export function selectableSensors(readings: readonly FlatReading[], filter: string | undefined, grants: readonly string[]): FlatReading[] {
  return readings
    .filter((r) => grants.some((g) => sensorGlobMatch(g, r.id)) && (!filter || sensorGlobMatch(filter, r.id)))
    .sort((a, b) => a.id.localeCompare(b.id));
}
