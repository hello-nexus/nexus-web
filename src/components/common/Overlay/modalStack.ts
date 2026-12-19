import type { RefObject } from 'react';
import { getInputSource } from '../../../app/cobrowse/attribution';
import { isRepBlockedElement } from '../../../lib/repAccess';

/**
 * Shared open-modal stack. Every open modal/overlay/drawer registers one
 * entry here so a single document-level keydown listener can arbitrate
 * Escape/Enter/Tab against the topmost entry only - independent per-instance
 * listeners would otherwise all fire on one keypress when modals stack.
 */
export interface ModalStackEntry {
  id: string;
  containerRef: RefObject<HTMLElement | null>;
  trapFocus: boolean;
  /** Names a surface whose own editor keeps its history shortcut live while this entry is on top. */
  historyScope?: string;
  /** Returns true when it dismissed the modal, so the key event is consumed. */
  onEscape: () => boolean;
  /** Returns true when it acted on the key, so the key event is consumed. */
  onEnter: () => boolean;
}

const stack: ModalStackEntry[] = [];
let listenerAttached = false;

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].map(s => `${s}:not([hidden])`).join(',');

export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
}

// Portaled popovers live outside the modal that opened them. Each one registers
// here with its anchor so a modal's Tab trap can cycle through the ones anchored
// inside it, instead of wrapping past them.
const portaledPopovers = new Map<HTMLElement, HTMLElement>();

export function registerPortaledPopover(popover: HTMLElement, anchor: HTMLElement): void {
  portaledPopovers.set(popover, anchor);
}

export function unregisterPortaledPopover(popover: HTMLElement): void {
  portaledPopovers.delete(popover);
}

function getTrapFocusables(container: HTMLElement): HTMLElement[] {
  const focusable = getFocusableElements(container);
  for (const [popover, anchor] of portaledPopovers) {
    if (container.contains(anchor) && popover.isConnected) focusable.push(...getFocusableElements(popover));
  }
  return focusable;
}

/**
 * Select's open listbox (and DatePicker-style popups, and portaled Popovers)
 * can portal their interactive content straight onto document.body, outside
 * the modal surface's own subtree. Treat focus there as still "inside" so the
 * trap doesn't yank it back mid-navigation of an open dropdown.
 */
function isWithinPortaledControl(active: Element): boolean {
  return active.closest('[role="listbox"], [role="combobox"], [data-portaled-popover]') !== null;
}

/**
 * Wraps Tab/Shift+Tab at the first/last focusable descendant of `container`,
 * and pulls focus back in if it has already left the container by some other
 * means. Leaves non-boundary Tab presses to the browser's native tab order.
 */
export function applyTabTrap(e: KeyboardEvent, container: HTMLElement): void {
  const focusable = getTrapFocusables(container);
  const active = document.activeElement;

  if (focusable.length === 0) {
    e.preventDefault();
    container.focus();
    return;
  }

  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  const isInside = active instanceof Element
    && (container.contains(active) || isWithinPortaledControl(active));

  if (e.shiftKey) {
    if (!isInside || active === first) {
      e.preventDefault();
      last.focus();
    }
  } else if (!isInside || active === last) {
    e.preventDefault();
    first.focus();
  }
}

function topEntry(): ModalStackEntry | undefined {
  return stack[stack.length - 1];
}

function handleGlobalKeyDown(e: KeyboardEvent) {
  const top = topEntry();
  if (!top) return;

  if (e.key === 'Escape') {
    // A popover over the modal already took this press (see Popover).
    if (e.defaultPrevented) return;
    if (top.onEscape()) e.preventDefault();
    return;
  }
  if (e.key === 'Enter') {
    // A rep's Enter never confirms a dialog the rep may not operate.
    if (getInputSource() === 'rep' && isRepBlockedElement(top.containerRef.current)) return;
    if (top.onEnter()) e.preventDefault();
    return;
  }
  if (e.key === 'Tab' && top.trapFocus) {
    const container = top.containerRef.current;
    if (container) applyTabTrap(e, container);
  }
}

/** Dismisses the topmost modal through its own Escape path; true when it closed. */
export function escapeTopModal(): boolean {
  return topEntry()?.onEscape() ?? false;
}

function ensureListener() {
  if (listenerAttached || typeof document === 'undefined') return;
  // Bubble phase (not capture): a nested control that calls
  // stopPropagation() on its own Escape/Enter handling (e.g. an inline
  // rename field) must still be able to keep the key from reaching this
  // stack, the same way it could suppress a per-instance bubble listener.
  document.addEventListener('keydown', handleGlobalKeyDown);
  listenerAttached = true;
}

function teardownListenerIfEmpty() {
  if (stack.length === 0 && listenerAttached) {
    document.removeEventListener('keydown', handleGlobalKeyDown);
    listenerAttached = false;
  }
}

const openListeners = new Set<() => void>();
let restoringFocus = false;

/** Hands focus back to `el` as a modal closes; tooltips do not open on it. */
export function restoreFocusAfterModal(el: HTMLElement): void {
  restoringFocus = true;
  try { el.focus(); } finally { restoringFocus = false; }
}

export function isRestoringModalFocus(): boolean {
  return restoringFocus;
}

/** Calls `listener` whenever a modal opens; returns the unsubscribe. Tooltips close on it. */
export function onModalOpen(listener: () => void): () => void {
  openListeners.add(listener);
  return () => { openListeners.delete(listener); };
}

export function pushModalStackEntry(entry: ModalStackEntry): void {
  stack.push(entry);
  ensureListener();
  for (const listener of [...openListeners]) listener();
}

export function removeModalStackEntry(id: string): void {
  const idx = stack.findIndex(e => e.id === id);
  if (idx !== -1) stack.splice(idx, 1);
  teardownListenerIfEmpty();
}

export function isTopmostModalStackEntry(id: string): boolean {
  return topEntry()?.id === id;
}

/**
 * True when no modal is open, `el` sits inside the topmost modal, or the topmost
 * modal is tagged with `scopeTag` (a surface such as a drawer or sheet whose edits
 * belong to the history asking). A page-level history passes neither, so any open
 * modal mutes it.
 */
export function isActiveHistoryScope(el?: HTMLElement | null, scopeTag?: string): boolean {
  const top = topEntry();
  if (!top) return true;
  if (scopeTag !== undefined && top.historyScope === scopeTag) return true;
  const container = top.containerRef.current;
  return !!el && !!container && container.contains(el);
}

export function modalStackSize(): number {
  return stack.length;
}

export function resetModalStackForTests(): void {
  stack.length = 0;
  teardownListenerIfEmpty();
}
