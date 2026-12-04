// Errors of side-loaded apps, kept in memory for the tile that shows them. These never leave
// this machine: a side-loaded app's content is the developer's own, so nothing here is uploaded.

import { useSyncExternalStore } from 'react';

export interface DevError {
  message: string;
  line: number | null;
}

const errors = new Map<string, DevError>();
const listeners = new Set<() => void>();

function emit(): void {
  for (const fn of listeners) fn();
}

/** The error text plus the first stack frame's line, when the stack carries one. */
export function describeDevError(error: Error): DevError {
  const frame = /^\s*at .*?:(\d+)(?::\d+)?\)?\s*$/m.exec(error.stack ?? '');
  return { message: error.message, line: frame ? Number(frame[1]) : null };
}

export function recordDevError(appId: string, error: Error): void {
  errors.set(appId, describeDevError(error));
  emit();
}

export function clearDevError(appId: string): void {
  if (errors.delete(appId)) emit();
}

export function useDevError(appId: string): DevError | null {
  return useSyncExternalStore(
    (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    () => errors.get(appId) ?? null,
  );
}

export function resetDevErrorsForTests(): void {
  errors.clear();
  listeners.clear();
}
