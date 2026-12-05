// Tracks profile-switch dispatches in flight. An app-data reset respawns every app that keeps profile data,
// the app that asked for the switch included, so the reset waits for the switch request to have been answered.
//
// What this guarantees: the host does not respawn while a `profiles.switch` request it sent is still
// outstanding (the service replies before it switches, so the reply is on its way by then). What it does
// not: that the reply has reached the app's worker. The reply travels to the worker as a thread message the
// host cannot observe being received, so an app must still treat code after `await dispatch(...)` as
// possibly cut off and confirm the result from `profiles.list` once it remounts.
//
// Only switch dispatches are tracked, per call, and each is released after a bound whatever happens: a hung
// request, or other apps' continuous polling, can never hold a respawn back.

export const PROFILE_SWITCH_ACTION = 'profiles.switch';

/** The longest a reset waits for one switch request; a request that has not answered by then no longer holds it. */
export const SWITCH_HOLD_MAX_MS = 5000;

interface Hold { ended: boolean; end: () => void }
interface Waiter { pending: Set<Hold>; run: () => void }

const open = new Set<Hold>();
const waiters: Waiter[] = [];

/** Marks a switch dispatch in flight; call the returned function when its request has settled. */
export function beginSwitchDispatch(): () => void {
  const hold: Hold = { ended: false, end: () => {} };
  const timer = setTimeout(() => hold.end(), SWITCH_HOLD_MAX_MS);
  hold.end = () => {
    if (hold.ended) return;
    hold.ended = true;
    clearTimeout(timer);
    open.delete(hold);
    for (const w of [...waiters]) {
      w.pending.delete(hold);
      if (w.pending.size === 0) {
        waiters.splice(waiters.indexOf(w), 1);
        // One waiter that throws must not stop the ones after it.
        try { w.run(); } catch { /* the waiter's own failure */ }
      }
    }
  };
  open.add(hold);
  return hold.end;
}

/** Runs `fn` now when no switch request is outstanding, otherwise once every one outstanding now has settled or timed out. */
export function afterSwitchDispatches(fn: () => void): void {
  if (open.size === 0) {
    fn();
    return;
  }
  waiters.push({ pending: new Set(open), run: fn });
}

/** Test seam. */
export function _resetDispatchIdleForTests(): void {
  for (const h of [...open]) h.end();
  open.clear();
  waiters.length = 0;
}
