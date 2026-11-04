// In-flight Wingman asks across surfaces (search bar, page), so the page can refetch when another surface finishes one.

export interface WingmanActivity {
  active: number;
  finished: number;
}

let snapshot: WingmanActivity = { active: 0, finished: 0 };
const listeners = new Set<() => void>();

function publish(next: WingmanActivity): void {
  snapshot = next;
  listeners.forEach((l) => l());
}

export const wingmanAskStarted = () => publish({ ...snapshot, active: snapshot.active + 1 });
export const wingmanAskFinished = () => publish({ active: Math.max(0, snapshot.active - 1), finished: snapshot.finished + 1 });
export const getWingmanActivity = () => snapshot;

export function subscribeWingmanActivity(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
