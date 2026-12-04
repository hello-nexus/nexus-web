import { useCallback, useEffect, useRef, useState } from 'react';
import { patchPcSetupRadiator, type PcSetupRecord } from '../api/pcSetup';

export interface RadiatorMoveApi {
  /** The mount as shown: a move in flight shows at once, before the saved record carries it. */
  mountChoice: string | null;
  moveFailed: boolean;
  clearFailed: () => void;
  move: (mount: string | null) => Promise<void>;
}

/**
 * The radiator mount write. The service's write is by record rev. Each move carries a sequence number and only the latest may retry or touch the pending and error state.
 * A stale rev answers with the current record: retry once on its rev unless it holds a mount this view did not write, which is another writer's pick and is left alone.
 */
export function useRadiatorMove(record: PcSetupRecord | null): RadiatorMoveApi {
  const [pendingMove, setPendingMove] = useState<{ mount: string | null; rev: number | null } | null>(null);
  const [moveFailed, setMoveFailed] = useState(false);
  const mountChoice = pendingMove ? pendingMove.mount : record?.setup.case?.radiatorMount ?? null;
  useEffect(() => {
    if (pendingMove?.rev != null && record && record.rev >= pendingMove.rev) setPendingMove(null);
  }, [record, pendingMove]);
  const moveSeq = useRef(0);
  const writtenMounts = useRef(new Set<string>());
  const move = useCallback(async (mount: string | null) => {
    if (!record) return;
    const seq = ++moveSeq.current;
    const base = record.setup.case?.radiatorMount ?? null;
    if (mount) writtenMounts.current.add(mount);
    setMoveFailed(false);
    setPendingMove({ mount, rev: null });
    let result = await patchPcSetupRadiator(record.rev, mount);
    if (seq !== moveSeq.current) return;
    if (result.kind === 'conflict') {
      const theirs = result.record.setup.case?.radiatorMount ?? null;
      if (theirs !== base && !(theirs !== null && writtenMounts.current.has(theirs))) { setPendingMove(null); return; }
      result = await patchPcSetupRadiator(result.record.rev, mount);
      if (seq !== moveSeq.current) return;
    }
    if (result.kind === 'saved') { const rev = result.rev; setPendingMove({ mount, rev }); return; }
    setPendingMove(null);
    setMoveFailed(true);
  }, [record]);
  const clearFailed = useCallback(() => setMoveFailed(false), []);
  return { mountChoice, moveFailed, clearFailed, move };
}
