import { WINGMAN_BUILD } from '../lib/wingmanBuild';
import { useWingmanFooterLive } from './useWingmanFooterLive';

export { WINGMAN_APP_KEY } from './wingmanAppKey';

export interface WingmanFooter {
  /** The Wingman page exists in this build: the footer row is its only entry, with or without Wingman Pro. */
  show: boolean;
  /** Wingman is working: a chat reply streaming, a widget being built, or a scan running. */
  working: boolean;
  /** Flagged Scan findings the user has not looked at yet; 0 when none or Scan is unavailable. */
  badge: number;
  /** The service records what the user has seen, so the badge can say "since you last looked". */
  badgeTracked: boolean;
}

const NO_FOOTER: WingmanFooter = { show: false, working: false, badge: 0, badgeTracked: false };
const usePublicFooter = (): WingmanFooter => NO_FOOTER;

/** The footer Wingman row's state. The public flavor has no row, and never loads the Scan client behind it. */
export const useWingmanFooter: (online: boolean, wingmanActive: boolean) => WingmanFooter = WINGMAN_BUILD ? useWingmanFooterLive : usePublicFooter;
