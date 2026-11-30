import { MOD_GATE, MOD_RATE, STUDIO_MOD_SOURCES } from './studioCompiler';
import { PATTERN_BLEND_PARAMS, STUDIO_BLOCKS, STUDIO_COST_BUDGET, STUDIO_STAGES, STUDIO_STAGE_LIMIT, type StudioParam } from './studioBlocks';

/** Blocks that color with palettes or colors of their own; an authored effect must color through the wheel instead. */
export const NON_WHEEL_COLOR_BLOCKS: readonly string[] = ['palette', 'colors'];

const optionName = (key: string) => key.slice(key.lastIndexOf('.') + 1);

function paramJson(p: StudioParam) {
  return {
    key: p.key, min: p.min, max: p.max, step: p.step, default: p.def,
    ...(p.options ? { options: p.options.map(optionName) } : {}),
    ...(p.whole ? { whole: true } : {}),
    ...(p.toggle ? { toggle: true } : {}),
  };
}

/** The block library as an authoring reference, derived from the same table the Studio compiles from. */
export function studioCatalog() {
  return {
    stages: STUDIO_STAGES,
    stageLimits: STUDIO_STAGE_LIMIT,
    costBudget: STUDIO_COST_BUDGET,
    modSources: STUDIO_MOD_SOURCES,
    modRate: MOD_RATE,
    modGate: MOD_GATE,
    blendParamsOnLaterPatterns: PATTERN_BLEND_PARAMS.map(paramJson),
    blocks: STUDIO_BLOCKS
      .filter(b => !NON_WHEEL_COLOR_BLOCKS.includes(b.type))
      .map(b => ({
        type: b.type, stage: b.stage, cost: b.cost,
        params: b.params.map(paramJson),
        ...(b.audio ? { audio: b.audio } : {}),
      })),
  };
}
