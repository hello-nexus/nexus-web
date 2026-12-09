import type { GameReport } from '../api/fps';
import type { ReportPayload } from './payload';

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

export function samplePayload(over: Partial<ReportPayload> = {}): ReportPayload {
  const report = sampleReport();
  return {
    version: 1,
    language: 'en',
    strings: {},
    prefs: { timeFormat: '24h', dateFormat: 'system', numberFormat: 'system', tempUnit: 'c' },
    gameName: 'Sample Game',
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
    ...over,
  };
}
