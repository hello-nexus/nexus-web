/**
 * Display and typed entry for a slider whose stored value is a count of `scale`-ths of a second
 * (a param with step 1 / scale), so it reads and accepts real seconds.
 */
export function secondsDisplay(scale: number, format: (seconds: string) => string) {
  const decimals = Math.max(0, Math.round(Math.log10(scale)));
  return {
    formatValue: (v: number) => format((v / scale).toFixed(decimals)),
    entryMap: {
      toEntry: (v: number) => v / scale,
      fromEntry: (typed: number) => Math.round(typed * scale),
    },
  };
}
