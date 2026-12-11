/** When the stamp lands; ProCelebration.module.scss keeps $stamp-at + $stamp-dur * 0.86 equal to it. */
export const IMPACT_AT_MS = 1560;
/** The converging light streaks start forming at this time. */
export const FORM_AT_MS = 500;
/** Sheen sweeps across the stamped badge. */
export const SHEEN_AT_MS = [2300, 3900] as const;
/** Embers drift up from here until the hero leaves. */
export const EMBERS_FROM_MS = 1900;
/** Time from mount until the hero starts to leave. */
export const HOLD_MS = 5000;
/** The hero dissolving and the app coming back. */
export const EXIT_MS = 1100;
/** Shorter, plain fade for reduced motion. */
export const REDUCED_HOLD_MS = 1200;
export const REDUCED_EXIT_MS = 300;
