import { useCallback, useState } from 'react';
import { isRemotePaired } from '../../../api/service';
import type { PrivilegedMode, PrivilegedRefusal } from '../../../api/presetTransfer';
import { PrivilegedImportDialog } from './PrivilegedImportDialog';

interface Pending {
  kinds: string[];
  answer: (mode: PrivilegedMode | null) => void;
}

/**
 * Runs an import that can carry privileged Deck actions: sends it unasked, and
 * when the service lists some, asks and sends it again with the answer. Only the
 * PC itself may keep them, so a remote page drops them without asking. `run`
 * resolves null when the user cancels. Render `dialog` once.
 */
export function usePrivilegedImport() {
  const [pending, setPending] = useState<Pending | null>(null);

  const run = useCallback(async <R extends { kind: string }>(
    send: (privileged?: PrivilegedMode) => Promise<R | PrivilegedRefusal>,
  ): Promise<Exclude<R, PrivilegedRefusal> | null> => {
    const first = await send(isRemotePaired ? 'drop' : undefined);
    // A refusal only answers a send that named no mode.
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
