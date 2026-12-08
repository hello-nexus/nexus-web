import { describe, expect, it } from 'vitest';
import { SEPARATOR_ID, arrangedPinned } from './sidebarArrange';

const LIST = ['a', 'b', 'c', SEPARATOR_ID, 'r'];

describe('arrangedPinned', () => {
  it('pins the recent row dropped on a pinned slot, at that slot', () => {
    expect(arrangedPinned(LIST, 'r', 'b')).toEqual(['a', 'r', 'b', 'c']);
  });

  it('pins the recent row dropped on the separator after the last pinned row', () => {
    expect(arrangedPinned(LIST, 'r', SEPARATOR_ID)).toEqual(['a', 'b', 'c', 'r']);
  });

  it('unpins a pinned row dropped on the recent row', () => {
    expect(arrangedPinned(LIST, 'b', 'r')).toEqual(['a', 'c']);
  });

  it('unpins a pinned row dropped on the separator', () => {
    expect(arrangedPinned(LIST, 'c', SEPARATOR_ID)).toEqual(['a', 'b']);
  });

  it('reorders within the pinned rows', () => {
    expect(arrangedPinned(LIST, 'a', 'c')).toEqual(['b', 'c', 'a']);
  });

  it('returns null for a no-op, an unknown id, or without a separator uses the whole list', () => {
    expect(arrangedPinned(LIST, 'a', 'a')).toBeNull();
    expect(arrangedPinned(LIST, 'x', 'a')).toBeNull();
    expect(arrangedPinned(['a', 'b'], 'a', 'b')).toEqual(['b', 'a']);
  });

  it('unpins a pinned row dropped on a trailing separator with no recent row', () => {
    const list = ['a', 'b', 'c', SEPARATOR_ID];
    expect(arrangedPinned(list, 'b', SEPARATOR_ID)).toEqual(['a', 'c']);
    expect(arrangedPinned(list, 'c', SEPARATOR_ID)).toEqual(['a', 'b']);
  });
});
