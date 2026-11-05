import { blockParams, compileStudio, makeBlock, recipeCost, stageCount, type StudioBlock, type StudioRecipe } from './studioCompiler';
import { STUDIO_COST_BUDGET, STUDIO_STAGES, STUDIO_STAGE_LIMIT, studioBlock } from './studioBlocks';
import { isRecipe } from './studioLibrary';
import { STUDIO_UID_RE } from '../../../../api/customEffects';
import { studioCatalog } from './studioCatalog';

export const STUDIO_COMPILE_TOPIC = 'studio/compile';

export interface StudioCompileFrame {
  kind?: string;
  requestId?: string;
  recipe?: string;
  effectId?: string;
}

export interface StudioCompileReply {
  frag?: string;
  recipe?: StudioRecipe;
  catalog?: unknown;
  errors?: string[];
}

const isObj = (o: unknown): o is Record<string, unknown> => !!o && typeof o === 'object' && !Array.isArray(o);
const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/**
 * Fills what an author may leave out (uids, param defaults, base adjustments) and checks what the Studio
 * itself enforces, so a saved recipe opens in the Studio exactly as one built there.
 */
export function normalizeRecipe(input: unknown): { recipe: StudioRecipe } | { errors: string[] } {
  if (!isObj(input) || !Array.isArray(input.blocks) || input.blocks.length === 0) {
    return { errors: ['recipe must be an object with a non-empty blocks array'] };
  }
  const errors: string[] = [];
  const seen = new Set<string>();
  const blocks: StudioBlock[] = [];
  input.blocks.forEach((raw, i) => {
    if (!isObj(raw) || typeof raw.type !== 'string' || !studioBlock(raw.type)) {
      errors.push(`blocks[${i}]: unknown block type '${String(isObj(raw) ? raw.type : raw)}'`);
      return;
    }
    const def = studioBlock(raw.type)!;
    const block = makeBlock(raw.type);
    const known = new Map(blockParams(def, false).map(p => [p.key, p]));
    if (isObj(raw.params)) {
      for (const [key, value] of Object.entries(raw.params)) {
        const p = known.get(key);
        if (!p) {
          errors.push(`blocks[${i}] (${raw.type}): unknown param '${key}'; valid: ${[...known.keys()].join(', ') || 'none'}`);
        } else if (typeof value !== 'number' || !Number.isFinite(value)) {
          errors.push(`blocks[${i}] (${raw.type}): param '${key}' must be a number`);
        } else {
          block.params[key] = clamp(value, p.min, p.max);
        }
      }
    }
    if (typeof raw.uid === 'string' && STUDIO_UID_RE.test(raw.uid) && !seen.has(raw.uid)) block.uid = raw.uid;
    seen.add(block.uid);
    if (raw.mods !== undefined) block.mods = raw.mods as StudioBlock['mods'];
    blocks.push(block);
  });
  if (errors.length) return { errors };

  const recipe: StudioRecipe = {
    v: 1,
    blocks,
    speed: clamp(num(input.speed, 50), -100, 100),
    hue: clamp(num(input.hue, 0), 0, 1),
    saturation: clamp(num(input.saturation, 1), 0, 2),
    contrast: clamp(num(input.contrast, 1), 0, 2),
    ...(typeof input.colorize === 'number' ? { colorize: clamp(input.colorize, 0, 1) } : {}),
  };
  if (Array.isArray(input.knobs)) {
    const keys = new Map(blocks.map(b => [b.uid, new Set(blockParams(studioBlock(b.type)!, false).map(p => p.key))]));
    recipe.knobs = input.knobs
      .filter((k): k is { uid: string; key: string } => isObj(k) && typeof k.uid === 'string' && typeof k.key === 'string' && !!keys.get(k.uid)?.has(k.key));
  }

  for (const stage of STUDIO_STAGES) {
    if (stageCount(recipe, stage) > STUDIO_STAGE_LIMIT[stage]) errors.push(`at most ${STUDIO_STAGE_LIMIT[stage]} ${stage} blocks`);
  }
  if (stageCount(recipe, 'pattern') < 1) errors.push('at least one pattern block is required');
  if (stageCount(recipe, 'color') !== 1) errors.push('exactly one color block is required');
  if (recipeCost(recipe) > STUDIO_COST_BUDGET) errors.push(`recipe cost ${recipeCost(recipe)} exceeds the budget of ${STUDIO_COST_BUDGET}`);
  if (errors.length) return { errors };
  if (!isRecipe(recipe)) return { errors: ['recipe is not a valid Studio recipe (check mods: source, amount, rate and gate ranges)'] };
  return { recipe };
}

/** Pure handling of one request frame; null when the frame is not a request. */
export function answerStudioRequest(frame: StudioCompileFrame): StudioCompileReply | null {
  if (frame.kind === 'catalog') return { catalog: studioCatalog() };
  if (frame.kind !== 'compile') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(frame.recipe ?? '');
  } catch {
    return { errors: ['recipe is not valid JSON'] };
  }
  const result = normalizeRecipe(parsed);
  if ('errors' in result) return result;
  try {
    return { frag: compileStudio(result.recipe, { bake: true }).frag, recipe: result.recipe };
  } catch (e) {
    return { errors: [`compile failed: ${e instanceof Error ? e.message : String(e)}`] };
  }
}
