// Which elements a rep may not operate. A button inside a blocked region can opt back in
// with the dismiss mark, which is for a dialog's own close or cancel control only.

export const NO_REP_SELECTOR = '[data-assist-no-rep]';
export const REP_DISMISS_SELECTOR = '[data-assist-rep-dismiss]';

/** True when the element sits inside a blocked region, dismiss control or not. */
export function isInRepBlockedRegion(el: Element | null): boolean {
  return !!el?.closest(NO_REP_SELECTOR);
}

/** True when the element sits inside a blocked region and is not a marked dismiss button within it. */
export function isRepBlockedElement(el: Element | null): boolean {
  const blocked = el?.closest(NO_REP_SELECTOR);
  if (!blocked) return false;
  const dismiss = el?.closest(REP_DISMISS_SELECTOR);
  if (!dismiss || !blocked.contains(dismiss)) return true;
  // tagName, not instanceof: the rep viewer checks elements from the replay frame's realm.
  return !(dismiss.tagName === 'BUTTON' || dismiss.getAttribute('role') === 'button');
}
