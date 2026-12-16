// Finding keys the user has looked at this session, so the sidebar badge can drop the moment the page shows them,
// before the service's own record is read again.

let seen: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

function publish(next: ReadonlySet<string>): void {
  seen = next;
  listeners.forEach(l => l());
}

export const getSeenKeys = (): ReadonlySet<string> => seen;
export const addSeenKeys = (keys: Iterable<string>): void => publish(new Set([...seen, ...keys]));
export const removeSeenKeys = (keys: Iterable<string>): void => {
  const drop = new Set(keys);
  publish(new Set([...seen].filter(k => !drop.has(k))));
};
/** Test hook. */
export const clearSeenKeys = (): void => publish(new Set());

export function subscribeSeenKeys(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
