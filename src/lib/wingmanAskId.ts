/** A fresh id for one Wingman ask, so it can be cancelled before the first status read. Plain characters only: the service refuses anything else. */
export function newWingmanAskId(): string {
  const random = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return random.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
}
