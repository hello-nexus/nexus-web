// Which elements a rep may not operate. A control inside a blocked region can opt back in
// with the dismiss mark, which is for a dialog's own close or cancel control only.

export const NO_REP_SELECTOR = '[data-assist-no-rep]';
export const REP_DISMISS_SELECTOR = '[data-assist-rep-dismiss]';

/** True when the element sits inside a blocked region and is not a dismiss control within it. */
export function isRepBlockedElement(el: Element | null): boolean {
  const blocked = el?.closest(NO_REP_SELECTOR);
  if (!blocked) return false;
  const dismiss = el?.closest(REP_DISMISS_SELECTOR);
  return !(dismiss && blocked.contains(dismiss));
}
