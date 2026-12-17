import type { PreparedConsoleEnd } from './consoleApi';

// The end route needs a single-use challenge that lives only seconds, and signing is async,
// so a closing tab cannot do either. The signed request is kept fresh in memory instead and
// fired synchronously from pagehide.

/** Shorter than the server's challenge lifetime, with room for clock-free aging. */
const REFRESH_MS = 12_000;
const MAX_AGE_MS = 24_000;

export interface UnloadEnder {
  /** Sends the prepared end request if it is still fresh; true when it went out. */
  fire(): boolean;
  stop(): void;
}

export interface UnloadEnderDeps {
  prepare: () => Promise<PreparedConsoleEnd>;
  now?: () => number;
}

export function startUnloadEnder(deps: UnloadEnderDeps): UnloadEnder {
  const now = deps.now ?? (() => Date.now());
  let latest: { end: PreparedConsoleEnd; at: number } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;

  const refresh = () => {
    timer = null;
    const startedAt = now();
    deps.prepare().then(
      (end) => { if (!stopped) latest = { end, at: startedAt }; },
      () => { latest = null; },
    ).finally(() => {
      if (!stopped) timer = setTimeout(refresh, REFRESH_MS);
    });
  };
  refresh();

  return {
    fire() {
      const held = latest;
      if (stopped || !held || now() - held.at > MAX_AGE_MS) return false;
      latest = null;
      return held.end.send();
    },
    stop() {
      stopped = true;
      latest = null;
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}
