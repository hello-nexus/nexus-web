import { createContext, useContext, type RefObject } from 'react';

/**
 * The box a hosted SDK widget's popups must stay inside. Null (the default, and everywhere outside a
 * sandboxed widget) means the whole viewport, so native popups behave as they always did.
 */
export const TileBoundsContext = createContext<RefObject<HTMLElement | null> | null>(null);

export const useTileBounds = (): RefObject<HTMLElement | null> | null => useContext(TileBoundsContext);
