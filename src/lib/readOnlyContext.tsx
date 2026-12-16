import { createContext, useContext, type ReactNode } from 'react';

const ReadOnlyContext = createContext(false);

/**
 * Provides a global read-only mode flag honored by shared input components
 * (buttons that mutate, toggles, sliders, selects, checkboxes, text inputs,
 * color/curve/LED map editors, drag-and-drop). Mounted by the assist-mode
 * dashboard entry so every allowed view offers no mutating controls.
 */
export function ReadOnlyProvider({ value, children }: { value: boolean; children: ReactNode }) {
  return <ReadOnlyContext.Provider value={value}>{children}</ReadOnlyContext.Provider>;
}

export function useReadOnly(): boolean {
  return useContext(ReadOnlyContext);
}
