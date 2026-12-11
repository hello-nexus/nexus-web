// Held in memory only: the intent has to survive the trip to Account > Billing (sign-in, checkout) inside one
// session, and must never outlive it or reach disk.
let pending = false;

/** The user chose Wingman Pro in the Wingman setup and left to sign in or subscribe. */
export function markWingmanProIntent(): void { pending = true; }

export function hasWingmanProIntent(): boolean { return pending; }

export function clearWingmanProIntent(): void { pending = false; }
