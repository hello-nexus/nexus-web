import type { DashboardSectionNavigate } from '../../engine/panelLayoutHelpers';
import { wingmanEffectEditSubtab } from '../../../api/wingmanWidgets';

/**
 * The edit button of a Wingman (code) effect: it opens Wingman's Lighting effects tab with that effect selected,
 * where the composer changes it. Undefined where there is no Wingman (the public flavor) or no way to leave the
 * page (the phone panel), so the card then has no button.
 */
export function wingmanEditHandler(
  wingmanBuild: boolean,
  navigate: DashboardSectionNavigate | undefined,
): ((effect: { id: string }) => void) | undefined {
  if (!wingmanBuild || !navigate) return undefined;
  return effect => navigate('wingman', { tab: wingmanEffectEditSubtab(effect.id) });
}
