import { arrayMove } from '@dnd-kit/sortable';

export const SEPARATOR_ID = '__sidebar-separator__';

// The pinned keys after a drag in the list [...pinned, separator, ...recent], or null when nothing moves.
export function arrangedPinned(sortableKeys: readonly string[], draggedId: string, overId: string): string[] | null {
  const from = sortableKeys.indexOf(draggedId);
  const to = sortableKeys.indexOf(overId);
  if (from < 0 || to < 0 || from === to) return null;
  const next = arrayMove([...sortableKeys], from, to);
  const sep = next.indexOf(SEPARATOR_ID);
  return sep < 0 ? next : next.slice(0, sep);
}
