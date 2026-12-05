import { setFanSpeed } from '../../../api/cooling';

/** A drag write that has not answered by now is given up on, so the history lock it holds always drops. */
export const FAN_DRAG_WRITE_TIMEOUT_MS = 10_000;

/** setFanSpeed that resolves null at the deadline and aborts the request; the relay path ignores the signal, so the race is what bounds it. */
export async function setFanSpeedBounded(id: string, speed: number, timeoutMs: number = FAN_DRAG_WRITE_TIMEOUT_MS): Promise<unknown> {
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<null>((resolve) => { timer = setTimeout(() => { abort.abort(); resolve(null); }, timeoutMs); });
  try {
    return await Promise.race([setFanSpeed(id, speed, undefined, abort.signal), deadline]);
  } finally {
    clearTimeout(timer);
  }
}
