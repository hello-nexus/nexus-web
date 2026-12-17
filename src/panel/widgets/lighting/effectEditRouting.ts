import type { DashboardSectionNavigate } from '../../engine/panelLayoutHelpers';
import { requestWingmanPrefill } from '../../../lib/wingmanPrefill';

/**
 * The edit button of a Wingman (code) effect: it opens the Wingman chat with the request started and left
 * unsent. Undefined where there is no Wingman (the public flavor) or no way to leave the page (the phone panel),
 * so the card then has no button.
 */
export function wingmanEditHandler(
  wingmanBuild: boolean,
  navigate: DashboardSectionNavigate | undefined,
  prompt: (name: string) => string,
): ((effect: { name: string }) => void) | undefined {
  if (!wingmanBuild || !navigate) return undefined;
  return effect => {
    requestWingmanPrefill(prompt(effect.name));
    navigate('wingman', { tab: 'chat' });
  };
}
