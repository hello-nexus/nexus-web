import type { DpiStage, DpiStagesState } from '../../../api/openRgbDpiStages';

/** The section shows only for a 200 that says the stages are editable. */
export function dpiStagesEditable(state: DpiStagesState | null): state is DpiStagesState {
  return state != null && state.editable === true && state.stages.length > 0;
}

/** Snaps a DPI onto the service's grid and range. */
export function clampDpi(state: Pick<DpiStagesState, 'minDpi' | 'maxDpi' | 'stepDpi'>, dpi: number): number {
  const step = Math.max(1, state.stepDpi);
  const snapped = state.minDpi + Math.round((dpi - state.minDpi) / step) * step;
  return Math.min(state.maxDpi, Math.max(state.minDpi, snapped));
}

export const canAddStage = (state: Pick<DpiStagesState, 'maxStages'>, stages: readonly DpiStage[]) => stages.length < state.maxStages;

export const canRemoveStage = (stages: readonly DpiStage[]) => stages.length > 1;

/** A new stage goes after the last: the next higher DPI (doubled, as the defaults climb) in the previous color. */
export function appendedStage(state: Pick<DpiStagesState, 'minDpi' | 'maxDpi' | 'stepDpi'>, stages: readonly DpiStage[]): DpiStage[] {
  const last = stages[stages.length - 1];
  if (!last) return [{ dpi: clampDpi(state, 800), color: '#00ffff' }];
  return [...stages, { dpi: clampDpi(state, last.dpi * 2), color: last.color }];
}

export function withoutStage(stages: readonly DpiStage[], index: number): DpiStage[] {
  return stages.filter((_, i) => i !== index);
}

export function withStageDpi(stages: readonly DpiStage[], index: number, dpi: number): DpiStage[] {
  return stages.map((s, i) => (i === index ? { ...s, dpi } : s));
}

export function withStageColor(stages: readonly DpiStage[], index: number, color: string): DpiStage[] {
  return stages.map((s, i) => (i === index ? { ...s, color: color.toLowerCase() } : s));
}
