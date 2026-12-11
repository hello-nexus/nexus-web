// Frame pacing numbers for the window's own render loop, so the Arc path can be measured from inside the page
// that the streamhost captures. Everything is collected over a window and reset by `take`.

export interface Spread { mean: number; p95: number; max: number }

export interface StatsSnapshot {
  windowMs: number;
  /** requestAnimationFrame callbacks per second, whether or not they drew. */
  rafHz: number;
  /** Frames actually drawn per second. */
  drawHz: number;
  /** Time between drawn frames, ms. */
  drawGapMs: Spread;
  /** Drawn frames whose gap exceeded 1.5 frame periods at the target rate. */
  lateFrames: number;
  /** CPU time spent issuing a frame, ms (the GPU's share is not visible from the page). */
  cpuMs: Spread;
  /** Pose samples per second, and the age of the pose in the frame when it was drawn, ms. */
  poseHz: number;
  poseAgeMs: Spread;
  /** How long a frame took to arrive after the phone stamped it, ms. */
  poseTransitMs: Spread;
}

const spread = (v: number[]): Spread => {
  if (v.length === 0) return { mean: 0, p95: 0, max: 0 };
  const s = [...v].sort((a, b) => a - b);
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  return { mean: round(mean), p95: round(s[Math.min(s.length - 1, Math.floor(s.length * 0.95))]), max: round(s[s.length - 1]) };
};
const round = (n: number) => Math.round(n * 10) / 10;

export class StreamStats {
  private start = 0;
  private rafs = 0;
  private lastDraw = 0;
  private gaps: number[] = [];
  private cpu: number[] = [];
  private ages: number[] = [];
  private transit: number[] = [];
  private poses = 0;

  private readonly targetHz: number;

  constructor(targetHz = 30) {
    this.targetHz = targetHz;
  }

  raf(now: number): void {
    if (this.start === 0) this.start = now;
    this.rafs++;
  }

  draw(now: number, cpuMs: number, poseAgeMs?: number): void {
    if (this.lastDraw > 0) this.gaps.push(now - this.lastDraw);
    this.lastDraw = now;
    this.cpu.push(cpuMs);
    if (poseAgeMs !== undefined) this.ages.push(poseAgeMs);
  }

  pose(transitMs: number): void {
    this.poses++;
    this.transit.push(transitMs);
  }

  /** The numbers since the last `take`, then a fresh window. */
  take(now: number): StatsSnapshot {
    const secs = Math.max(0.001, (now - this.start) / 1000);
    const late = this.gaps.filter(g => g > (1500 / this.targetHz)).length;
    const snap: StatsSnapshot = {
      windowMs: Math.round(secs * 1000),
      rafHz: round(this.rafs / secs),
      drawHz: round(this.cpu.length / secs),
      drawGapMs: spread(this.gaps),
      lateFrames: late,
      cpuMs: spread(this.cpu),
      poseHz: round(this.poses / secs),
      poseAgeMs: spread(this.ages),
      poseTransitMs: spread(this.transit),
    };
    this.start = now;
    this.rafs = 0;
    this.gaps = [];
    this.cpu = [];
    this.ages = [];
    this.transit = [];
    this.poses = 0;
    return snap;
  }
}
