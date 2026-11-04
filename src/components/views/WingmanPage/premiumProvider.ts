import type { WingmanStatus } from '../../../api/wingman';

/** Provider ids that run on this PC; every other listed provider counts as the cloud one. */
export const LOCAL_PROVIDER_IDS: readonly string[] = ['ollama', 'local'];

/** The listed cloud provider the Premium card can select, or null while none is available. */
export function premiumProvider(status: WingmanStatus) {
  return status.providers.find((p) => p.available && !LOCAL_PROVIDER_IDS.includes(p.id) && p.models.length > 0) ?? null;
}
