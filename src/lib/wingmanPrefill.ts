// A page elsewhere in the app asks the Wingman chat to open with text waiting in its box, unsent.
// Held until the chat takes it, so it works whether the Wingman page mounts after the request or is already up.

let pending: string | null = null;
const listeners = new Set<() => void>();

export function requestWingmanPrefill(text: string): void {
  pending = text;
  listeners.forEach(l => l());
}

/** The waiting text, once: null when none is waiting. */
export function takeWingmanPrefill(): string | null {
  const text = pending;
  pending = null;
  return text;
}

/** Runs `onRequest` for every request made after this call; the page also checks `takeWingmanPrefill` once on mount. */
export function subscribeWingmanPrefill(onRequest: () => void): () => void {
  listeners.add(onRequest);
  return () => { listeners.delete(onRequest); };
}
