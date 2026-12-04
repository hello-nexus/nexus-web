import { describe, expect, it } from 'vitest';
import { immersiveTeachesSwipeDown } from './immersiveSwipeHint';
import { lookupApp } from '../widgets/registry';

describe('immersiveTeachesSwipeDown', () => {
  it('teaches the swipe by default', () => {
    expect(immersiveTeachesSwipeDown({})).toBe(true);
    expect(immersiveTeachesSwipeDown(undefined)).toBe(true);
  });

  it('withholds it when the content owns vertical drags', () => {
    expect(immersiveTeachesSwipeDown({ immersiveSwipeCloses: false })).toBe(false);
  });

  it('is set on the built-in views that own vertical drags', () => {
    for (const type of ['snake', 'blocks', 'whiteboard']) {
      expect(immersiveTeachesSwipeDown(lookupApp(type)?.meta), type).toBe(false);
    }
  });
});
