import { useEffect, type RefObject } from 'react';

/**
 * Close-on-outside-click for dropdown popovers. Binds a `mousedown` listener
 * on the document while `enabled` is true; fires `onClose()` when the click
 * target is not a descendant of `ref`.
 *
 * Uses `mousedown` (not `click`) so the popover closes before any embedded
 * button's onClick fires.
 */
export function useClickOutside<T extends HTMLElement>(
  ref: RefObject<T | null>,
  onClose: () => void,
  enabled: boolean = true,
): void {
  useEffect(() => {
    if (!enabled) return;
    const handler = (e: MouseEvent) => {
      const el = ref.current;
      if (el && !el.contains(e.target as Node)) onClose();
    };
    const onAssistDismiss = (e: Event) => {
      const el = ref.current;
      const raw = (e as CustomEvent<{ target?: unknown }>).detail?.target;
      const target = raw instanceof Node ? raw : null;
      if (el && (!target || !el.contains(target))) onClose();
    };
    document.addEventListener('mousedown', handler);
    document.addEventListener('nexus:assist-outside-dismiss', onAssistDismiss);
    return () => {
      document.removeEventListener('mousedown', handler);
      document.removeEventListener('nexus:assist-outside-dismiss', onAssistDismiss);
    };
  }, [enabled, ref, onClose]);
}
