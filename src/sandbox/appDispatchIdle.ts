// Tracks host dispatches in flight, so an app-data reset (which respawns every app that keeps profile
// data) waits until the reply to an action that caused it has been handed to the app.

let inflight = 0;
const waiters: Array<() => void> = [];

function flush(): void {
  if (inflight > 0) return;
  for (const w of waiters.splice(0)) w();
}

/** Marks a dispatch in flight; call the returned function once its reply has been returned to the app. */
export function beginDispatch(): () => void {
  inflight += 1;
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    inflight -= 1;
    // A macrotask later, so the reply this dispatch returned has been delivered before a waiter respawns the app.
    if (inflight === 0) setTimeout(flush, 0);
  };
}

/** Runs `fn` now when no dispatch is in flight, otherwise once the last one has settled. */
export function afterDispatchesSettle(fn: () => void): void {
  if (inflight === 0) {
    fn();
    return;
  }
  waiters.push(fn);
}

/** Test seam. */
export function _resetDispatchIdleForTests(): void {
  inflight = 0;
  waiters.length = 0;
}
