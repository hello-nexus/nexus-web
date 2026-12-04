import { useCallback, useState } from 'react';

/**
 * A dialog the worker opens but the user can always close: dismissing hides it locally at once, and it
 * shows again only when the worker's `open` changes (a fresh false to true). An app that ignores the
 * `cancel` event therefore cannot keep a dialog on screen.
 */
export function useDismissable(open: boolean): [boolean, () => void] {
  const [state, setState] = useState({ open, dismissed: false });
  if (state.open !== open) setState({ open, dismissed: false });
  const dismiss = useCallback(() => setState((s) => ({ ...s, dismissed: true })), []);
  return [open && !(state.open === open && state.dismissed), dismiss];
}
