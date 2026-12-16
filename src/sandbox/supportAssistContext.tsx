// React context carrying whether the enclosing sandboxed app manifest declares
// `capabilities["support.assist"]` and which surface it is rendered on.
//
// The host-owned `ui-support-assist` element refuses to render (and makes zero
// network calls) unless the app declares the capability, is on the desktop
// `page` surface, and is not in preview or remote/assist mode.

import { createContext, useContext, type ReactNode } from 'react';

export interface SupportAssistHostContextValue {
  declared: boolean;
  surface: 'cell' | 'page' | 'immersive';
  preview: boolean;
}

const DEFAULT_VALUE: SupportAssistHostContextValue = {
  declared: false,
  surface: 'cell',
  preview: false,
};

const SupportAssistContext = createContext<SupportAssistHostContextValue>(DEFAULT_VALUE);
const SupportAssistDisallowedAncestorContext = createContext<boolean>(false);

export function SupportAssistProvider({
  declared,
  surface,
  preview,
  children,
}: SupportAssistHostContextValue & { children: ReactNode }) {
  return (
    <SupportAssistContext.Provider value={{ declared, surface, preview }}>
      {children}
    </SupportAssistContext.Provider>
  );
}

/** Marks a subtree (such as ui-layer, ui-manipulable, ui-sprite, or an interactive
 *  app ancestor) where `ui-support-assist` must refuse to render. */
export function SupportAssistDisallowedAncestorProvider({ children }: { children: ReactNode }) {
  return (
    <SupportAssistDisallowedAncestorContext.Provider value={true}>
      {children}
    </SupportAssistDisallowedAncestorContext.Provider>
  );
}

export function useSupportAssistContext(): SupportAssistHostContextValue {
  return useContext(SupportAssistContext);
}

export function useIsInDisallowedSupportAssistAncestor(): boolean {
  return useContext(SupportAssistDisallowedAncestorContext);
}
