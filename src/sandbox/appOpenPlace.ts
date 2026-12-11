/** The SDK action that asks the Nexus window to open a page; the service validates, the host navigates. */
export const OPEN_PLACE_ACTION = 'nexus.open';

const OPEN_PLACE_EVENT = 'nexus-open-place';

export interface OpenPlaceRequest { place: string; params?: Record<string, string> }

/** Reads the service's answer to nexus.open: the place and params it kept, or null when it refused. */
export function parseOpenPlaceAnswer(answer: unknown): OpenPlaceRequest | null {
  if (typeof answer !== 'object' || answer === null) return null;
  const outer = answer as { ok?: unknown; result?: unknown };
  if (outer.ok !== true || typeof outer.result !== 'object' || outer.result === null) return null;
  const r = outer.result as { ok?: unknown; place?: unknown; with?: unknown };
  if (r.ok !== true || typeof r.place !== 'string') return null;
  const params: Record<string, string> = {};
  if (typeof r.with === 'object' && r.with !== null) {
    for (const [k, v] of Object.entries(r.with)) if (typeof v === 'string') params[k] = v;
  }
  return { place: r.place, params };
}

export function requestOpenPlace(req: OpenPlaceRequest): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<OpenPlaceRequest>(OPEN_PLACE_EVENT, { detail: req }));
}

export function onOpenPlace(handler: (req: OpenPlaceRequest) => void): () => void {
  const listener = (e: Event) => handler((e as CustomEvent<OpenPlaceRequest>).detail);
  window.addEventListener(OPEN_PLACE_EVENT, listener);
  return () => window.removeEventListener(OPEN_PLACE_EVENT, listener);
}
