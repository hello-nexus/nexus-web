import limits from '../../sdk/docs/wingman/limits.json';

/** The sizes a Wingman widget may use, from the SDK's Wingman policy (the service validates against the same data). */
export const WINGMAN_WIDGET_SIZES: readonly string[] = limits.sizes;

/**
 * The sizes to offer for a Wingman widget: its declared sizes the policy still allows, in declared order. A widget
 * made before a size was withdrawn keeps running, and one that declares nothing allowed is offered the policy's
 * first size, so it is shown there instead of being dropped.
 */
export function wingmanWidgetSizes(declared: readonly string[] | undefined): string[] {
  const allowed = (declared ?? []).filter(size => WINGMAN_WIDGET_SIZES.includes(size));
  return allowed.length > 0 ? allowed : WINGMAN_WIDGET_SIZES.slice(0, 1);
}
