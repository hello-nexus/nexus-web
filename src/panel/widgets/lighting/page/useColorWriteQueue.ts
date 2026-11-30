import { useCallback, useMemo, useRef } from 'react';
import type { Pin } from '../../../../api/lighting';

export type ColorWriteQueue = ((pin: Pin, ids: string[]) => void) & {
  /** Drops the write still waiting and resolves once the one in flight has landed. */
  cancel: () => Promise<void>;
};

/**
 * Paces the pin writes a pointer drag produces: one request in flight, newest
 * wins. Paced by the write landing rather than a timer, so a slow write drops
 * the frames it outran instead of queueing them behind the pointer. The queued
 * entry carries its own target ids - the selection can change before the chain
 * drains.
 */
export function useColorWriteQueue(
  write: (ids: string[], pin: Pin) => Promise<unknown>,
): ColorWriteQueue {
  const state = useRef<{ inFlight: Promise<void> | null; queued: { pin: Pin; ids: string[] } | null }>(
    { inFlight: null, queued: null },
  );
  const writeRef = useRef(write);
  writeRef.current = write;
  // Ref-held so the .finally re-entry keeps one stable identity.
  const pumpRef = useRef<() => void>(() => {});
  const pump = useCallback(() => {
    const w = state.current;
    if (w.inFlight || !w.queued) return;
    const { pin, ids } = w.queued;
    w.queued = null;
    const done = writeRef.current(ids, pin).then(() => {}, () => {}).then(() => {
      w.inFlight = null;
      pumpRef.current();
    });
    w.inFlight = done;
  }, []);
  pumpRef.current = pump;

  return useMemo(() => Object.assign(
    (pin: Pin, ids: string[]) => {
      state.current.queued = { pin, ids };
      pump();
    },
    {
      cancel: async () => {
        state.current.queued = null;
        await state.current.inFlight;
      },
    },
  ), [pump]);
}
