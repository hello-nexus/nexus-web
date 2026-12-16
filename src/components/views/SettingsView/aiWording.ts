import { WINGMAN_BUILD } from '../../../lib/wingmanBuild';

// Keys under `settings.ai.` that the public flavor words as "AI Integration" and a Wingman build words as Wingman and
// MCP. Each has a twin under `settings.wingmanAi.` with the Wingman wording; the build picks one key, nothing is
// rewritten at runtime. Keys with a single wording (labels, status rows, Wingman-only sections) are not listed.
const WORDING_TWINS: ReadonlySet<string> = new Set([
  'assistant.model.description',
  'assistant.runtime.description',
  'assistant.runtime.label',
  'assistant.runtime.removeConfirmTitle',
  'capability.cooling.description',
  'capability.devices.description',
  'capability.history.description',
  'capability.lighting.description',
  'capability.profiles.description',
  'capability.telemetry.description',
  'guideLink',
  'master.description',
  'master.label',
  'remote.description',
  'rotate.confirmMessage',
  'title',
  'token.description',
]);

/** The locale key for an AI settings string, in this build's wording. `suffix` is the part after `settings.ai.`. */
export function aiKey(suffix: string, wingmanBuild: boolean = WINGMAN_BUILD): string {
  return wingmanBuild && WORDING_TWINS.has(suffix) ? `settings.wingmanAi.${suffix}` : `settings.ai.${suffix}`;
}
