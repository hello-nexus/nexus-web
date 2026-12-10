import type { GameReport } from '../api/fps';
import type { MetricHistorySeries } from '../api/monitoringHistory';
import { packMonitoring } from './historyPack';
import type { PackedMonitoring, ReportMonitoring, ReportPayload } from './payload';

/** A deterministic report and payload for tests and the sample export. */
export function sampleReport(steps = 120, series?: Record<string, (number | null)[]>): GameReport {
  const wave = (base: number, amp: number) => Array.from({ length: steps }, (_, i) => Math.round((base + amp * Math.sin(i / 7)) * 10) / 10);
  const startedUtcMs = Date.UTC(2026, 11, 7, 20, 0, 0);
  return {
    id: 'a'.repeat(32), gameKey: 'steam:1', gameName: 'Sample Game', store: 'steam',
    startedUtcMs, endedUtcMs: startedUtcMs + steps * 3000, focusedSec: steps * 3, avgFps: 143.6, low1Fps: 98.2, maxCpuTemp: 80, maxGpuTemp: 70,
    stepSec: 3,
    series: series ?? {
      fps: wave(140, 20), 'fps.low1': wave(95, 10), frametime: wave(7, 1), 'frametime.max': wave(14, 4),
      'cpu.load': wave(45, 20), 'gpu.load': wave(90, 8), 'cpu.temp': wave(65, 8), 'gpu.temp': wave(68, 5),
      'cpu.clock': wave(5000, 200), 'gpu.clock': wave(2600, 100), 'cpu.power': wave(70, 15), 'gpu.power': wave(250, 30),
      'ram.used': wave(14000, 800), 'gpu.vram': wave(9000, 600),
    },
    away: [{ startUtcMs: startedUtcMs + 30 * 3000, endUtcMs: startedUtcMs + 40 * 3000 }],
  };
}

/** Monitoring history over the sample report's span: every tab's series plus the FPS overlay's inputs. */
export function sampleMonitoring(over: Partial<ReportMonitoring> = {}): ReportMonitoring {
  const { startedUtcMs, endedUtcMs } = sampleReport();
  const steps = 60;
  const line = (base: number, amp: number) => Array.from({ length: steps }, (_, i) => {
    const v = Math.round((base + amp * Math.sin(i / 5)) * 10) / 10;
    return { t: startedUtcMs + Math.round(i * (endedUtcMs - startedUtcMs) / (steps - 1)), avg: v, max: v + 2 };
  });
  const series = (id: string, kind: MetricHistorySeries['kind'], name: string, base: number, amp: number, adapterLuid?: string): MetricHistorySeries =>
    ({ id, kind, name, adapterLuid, points: line(base, amp) });
  return {
    stepSeconds: 6,
    tabs: {
      cpu: [series('cpu', 'cpu', 'CPU Total', 45, 20), series('cpu-temp', 'cpu-temp', 'CPU Package', 65, 8)],
      gpu: [series('gpu:0:1', 'gpu', 'NVIDIA GeForce RTX 4080', 90, 8, '0:1'), series('gpu-temp:0:1', 'gpu-temp', 'NVIDIA GeForce RTX 4080', 68, 5, '0:1')],
      memory: [series('memory', 'memory', 'Memory Used', 55, 5)],
      storage: [series('disk-read', 'disk', 'Read', 5e6, 2e6), series('disk-write', 'disk', 'Write', 1e6, 5e5)],
      network: [series('net-in', 'net', 'Download', 2e5, 1e5), series('net-out', 'net', 'Upload', 5e4, 2e4)],
    },
    fans: [series('fan:cpu-fan', 'fan', 'CPU Fan', 1200, 200)],
    fps: line(140, 20),
    fpsSessions: [{ id: 's1', gameKey: 'steam:1', name: 'Sample Game', store: 'steam', startedUtcMs, endedUtcMs, avgFps: 144 }],
    apps: { cpu: [{ name: 'game.exe', avg: 30, max: 60, points: line(30, 10).map(p => ({ t: p.t, avg: p.avg })) }] },
    fanRoles: [{ id: 'fan:cpu-fan', role: 'cpu', name: 'CPU Fan' }],
    primaryGpu: 'NVIDIA GeForce RTX 4080',
    ...over,
  };
}

/** `sampleMonitoring` as the file embeds it. */
export function samplePackedMonitoring(over: Partial<ReportMonitoring> = {}): PackedMonitoring {
  return packMonitoring(sampleMonitoring(over));
}

export function samplePayload(over: Partial<ReportPayload> = {}): ReportPayload {
  const report = sampleReport();
  return {
    version: 1,
    language: 'en',
    strings: {},
    prefs: { timeFormat: '24h', dateFormat: 'system', numberFormat: 'system', tempUnit: 'c' },
    gameName: 'Sample Game',
    nexusVersion: '3.1.12',
    exportedUtcMs: report.endedUtcMs + 86_400_000,
    session: {
      startedUtcMs: report.startedUtcMs, endedUtcMs: report.endedUtcMs, focusedSec: report.focusedSec,
      avgFps: 144, p1Fps: 98, dispW: 2560, dispH: 1440, refreshHz: 165, fullscreen: true, capped: false,
    },
    report,
    fpsPoints: null,
    specs: {
      cpu: 'AMD Ryzen 7 7800X3D', gpus: ['NVIDIA GeForce RTX 4080'], memory: '32 GB DDR5-6000 (2 × 16 GB Corsair)',
      motherboard: 'ASUS ROG STRIX B650-E', drives: ['2 TB Samsung SSD 990 PRO', '1 TB WD Blue SN580'], os: 'Microsoft Windows 11 Pro (10.0.22631)',
    },
    monitoring: samplePackedMonitoring(),
    ...over,
  };
}
