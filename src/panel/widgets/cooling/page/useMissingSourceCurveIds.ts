import { useMemo } from 'react';
import { missingSourceCurveIds, type CurveDef } from '../../../../types/cooling';

/** {@link missingSourceCurveIds}, kept as the same Set while its members do not change, since sources re-arrive every tick. */
export function useMissingSourceCurveIds(curves: readonly CurveDef[], sources: readonly { id: string }[]): ReadonlySet<string> {
  const key = [...missingSourceCurveIds(curves, sources)].sort().join('\n');
  return useMemo(() => new Set(key ? key.split('\n') : []), [key]);
}
