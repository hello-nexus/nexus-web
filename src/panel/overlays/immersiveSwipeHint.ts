import type { AppMetadata } from '../widgets/types';

// The one place that decides whether the swipe-down onboarding applies to an
// immersive view: the hand animation and the "seen" flag both read it, so a
// view whose content owns vertical drags neither shows the hand nor uses up
// the first-run teaching.
export function immersiveTeachesSwipeDown(meta: Pick<AppMetadata, 'immersiveSwipeCloses'> | undefined): boolean {
  return meta?.immersiveSwipeCloses !== false;
}
