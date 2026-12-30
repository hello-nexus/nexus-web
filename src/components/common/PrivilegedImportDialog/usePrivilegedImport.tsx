import { useCallback, useState } from 'react';
import { isForceLanMode, isRemotePaired } from '../../../api/service';
import type { PrivilegedMode, PrivilegedRefusal, PrivilegedSend } from '../../../api/presetTransfer';
import { PrivilegedImportDialog } from './PrivilegedImportDialog';

interface Pending {
  kinds: string[];
  answer: (mode: PrivilegedMode | null) => void;
}

/** The service keeps privileged actions only for the desktop token: the dashboard on this PC. A panel page holds a panel session. */
function holdsDesktopToken(): boolean {
  const path = window.location.pathname;
  const panelPage = path === '/panel' || path === '/touch' || path.startsWith('/panel/');
  return !panelPage && (isForceLanMode() || !isRemotePaired);
}

/**
 * Runs an import that can carry privileged Deck actions: sends it with `ask`, and
 * when the service lists some, asks the user and sends it again with the answer.
 * A client without the desktop token drops them without asking. `run`
 * resolves null when the user cancels. Render `dialog` once.
 */
export function usePrivilegedImport() {
  const [pending, setPending] = useState<Pending | null>(null);

  const run = useCallback(async <R extends { kind: string }>(
    send: (privileged: PrivilegedSend) => Promise<R | PrivilegedRefusal>,
  ): Promise<Exclude<R, PrivilegedRefusal> | null> => {
    const first = await send(holdsDesktopToken() ? 'ask' : 'drop');
    // A refusal only answers the ask.
    if (first.kind !== 'privileged') return first as Exclude<R, PrivilegedRefusal>;
    const mode = await new Promise<PrivilegedMode | null>(answer => {
      setPending({ kinds: (first as PrivilegedRefusal).kinds, answer });
    });
    setPending(null);
    return mode ? await send(mode) as Exclude<R, PrivilegedRefusal> : null;
  }, []);

  const dialog = <PrivilegedImportDialog kinds={pending?.kinds ?? null} onAnswer={mode => pending?.answer(mode)} />;

  return { run, dialog };
}
