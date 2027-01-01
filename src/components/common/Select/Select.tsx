import { AlertTriangle, ChevronDown, Search } from 'lucide-react';
import {
  Children,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { usePortalRoot } from '../ThemeScope/ThemeScope';
import { useTranslation } from '../../../lib/i18n';
import { useHasMousePointer } from '../../../lib/pointerKind';
import classNames from 'classnames';
import { Spinner } from '../Spinner/Spinner';
import buttonStyles from '../Button/Button.module.scss';
import styles from './Select.module.scss';
import { HoverTooltip } from '../HoverTooltip/HoverTooltip';
import { getInputSource } from '../../../app/cobrowse/attribution';

/**
 * Themed select. Renders a button trigger and, when open, a listbox portaled to
 * `<body>` and clamped to the viewport, never the OS-native `<select>` popup,
 * which renders off-screen / fails to open on the Y70 kiosk WebView. One control
 * for every surface (desktop, phone, Y70) so the dropdown looks and behaves the
 * same everywhere.
 *
 * Accepts a flat `options` array or `<option>` children (value + text, with a
 * per-option `className`/`disabled` carried through). optgroups are unsupported;
 * group a flat list with `header` rows instead.
 *
 * A long dropdown grows an in-menu search field: on a device that has a fine
 * pointer and hover (mouse/keyboard desktop; not touch phones or the touch
 * kiosk) and once the list reaches SEARCH_MIN_OPTIONS, the open menu focuses a
 * search input that substring-filters the options. Arrow keys still walk the
 * (filtered) list and highlight the active row while focus stays in the input,
 * so typing narrows and Enter commits without leaving the keyboard.
 */
export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
  // Extra class on the option row (e.g. a styled "create new" affordance),
  // carried through from `<option className>` when options arrive as children.
  className?: string;
  // Marks the row as off limits to a Remote Assist rep.
  noRep?: boolean;
  // Glyph rendered before the label in both the trigger and the menu row (e.g.
  // a language flag). Decorative; the label carries the accessible text.
  icon?: ReactNode;
  // CSS font-family the menu row draws its label in, enlarged, so a font
  // picker previews each face; the trigger keeps the control's own font.
  fontFamily?: string;
  // Dim second line under the label in the menu row only (e.g. a caveat about
  // the choice); a newline inside it breaks to a further line. The trigger
  // shows the label alone.
  description?: string;
  // Renders a thin rule instead of a selectable row, grouping the options above
  // and below it. Non-navigable and removed from the a11y tree; value/label are
  // ignored.
  divider?: boolean;
  // Renders `label` as a section heading for the options that follow, up to the
  // next header. Not selectable or focusable and skipped by keyboard nav; while
  // searching it shows only if one of its options matches. value is ignored.
  header?: boolean;
  // Makes the row an action instead of a choice: activating it (click, Enter,
  // Space) runs this and leaves the menu open without committing any value or
  // moving the selection. The row may change in place afterwards (an async
  // "load more" that swaps itself for the loaded options).
  onAction?: () => void;
  // Action rows only: a request is in flight; the row shows aria-busy and
  // ignores activation.
  busy?: boolean;
  // Action rows only: accessible name while busy. The visible label stays in
  // layout, hidden, so the button keeps its idle size under the spinner.
  busyLabel?: string;
  // Action rows only: draws the row as the continuation of the option above it,
  // with no gap between them, and shares that option's selection tint when it is
  // the chosen one (e.g. a Resync beside the current item). Rows attached in a
  // run all follow the first non-attached option.
  attached?: boolean;
  // Action rows only: tooltip on the row's button.
  hint?: string;
  // Grid mode only (SelectProps.grid): the option's values for the columns after
  // the label, in order; an absent one leaves its column empty.
  cells?: readonly (string | undefined)[];
  // Grid mode only: one line across every column after the label, for an option
  // with nothing to put in them (e.g. an empty draft). Wins over `cells`.
  note?: string;
  // Grid mode only: drawn after the label (e.g. a status chip).
  badge?: ReactNode;
  // Choice rows only: a small icon button at the row's trailing edge (inside the action column in grid mode) that runs
  // `onSelect` and closes the menu, returning focus to the trigger, without choosing the row. Not drawn on a disabled row.
  // Pointer only (hidden from assistive tech, which reaches the same action elsewhere on the page).
  rowAction?: { icon: ReactNode; label: string; onSelect: () => void };
  // A saved choice that no longer resolves (e.g. a sensor that went missing):
  // the row, and the trigger while it is chosen, draw in the warning color with
  // a warning triangle in place of `icon` (grid and renderValue triggers draw
  // their own content). The label says what is wrong.
  warning?: boolean;
}

export interface SelectProps {
  value: string;
  onChange: (value: string) => void;
  options?: readonly SelectOption[];
  children?: ReactNode;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
  /** Tint the displayed value (selected label) with the accent color. */
  accentValue?: boolean;
  /** Shown dimmed when no option matches `value`. */
  placeholder?: string;
  /** Pins the trigger to an exact height (px), overriding its default
   *  content-driven padding - for aligning the control against a sibling of
   *  a fixed height (e.g. the monitoring history range picker matching the
   *  seek-bar block). Content stays vertically centered (.trigger is
   *  already a flex row). Omit to keep the default intrinsic height. */
  height?: number;
  /** Trigger shows only the selected option's icon - no label text, no
   *  chevron - for compact icon controls (e.g. a header language flag). The
   *  label still renders when the selected option has no icon, and the open
   *  menu is unchanged (icon + label rows). The selected label moves to the
   *  trigger's title since the text is no longer visible. */
  triggerIconOnly?: boolean;
  /** A control drawn inside the box, left of the value, as a sibling of the
   *  trigger so it can be a real button. Pressing it does not open the menu. */
  leadingAction?: ReactNode;
  /** A control drawn inside the box, immediately left of the chevron, as a
   *  sibling after the trigger so it can be a real button. Pressing it does
   *  not open the menu, and the trigger reserves room so text never runs under it. */
  trailingAction?: ReactNode;
  /** Draws the trigger's content for the selected option in place of its icon
   *  and label (e.g. a larger name followed by a status chip). Not called when
   *  no option is selected, where the placeholder shows. The menu is unchanged.
   *  Ignored in grid mode, where the trigger draws the option's grid cells. */
  renderValue?: (option: SelectOption) => ReactNode;
  /** Draws the trigger as a full-width bar and the menu at the same width, both
   *  laid out on one column grid so each option's `cells` line up under the bar
   *  and under the faint `headings` row (the first heading names the label
   *  column). `columns` is the CSS grid-template-columns of the label column and
   *  one per cell; the control adds a last column of its own that holds the
   *  chevron and attached actions.
   *  Text that does not fit ellipsizes with the full text in a HoverTooltip.
   *  On a phone the columns collapse and the cells stack under the label. */
  grid?: { headings: readonly string[]; columns: string };
  /** Which trigger edge the open menu lines up with when it is wider than the trigger. `end` keeps a menu under
   *  a right-aligned control inside its container instead of running past it. Defaults to `start`. */
  menuAlign?: 'start' | 'end';
}

// Trigger-to-menu gap and viewport-edge inset, px.
const GAP = 4;
const MARGIN = 8;
const MIN_MENU_HEIGHT = 96;
// The menu may grow past the trigger to fit its widest option, but no wider
// than this (base px) so one long label can't make it span the screen; it is
// also clamped to the viewport in reposition. Past the cap, the widest option
// ellipsizes.
const MAX_MENU_WIDTH = 448;
// Breathing room past the widest label so options aren't flush to the edge, px.
const MENU_WIDTH_PAD = 12;
const TYPEAHEAD_RESET_MS = 700;

// The in-menu search field appears only from this many entries up; below it a
// short list is faster to eyeball than to type.
const SEARCH_MIN_OPTIONS = 8;
function flattenText(node: ReactNode): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(flattenText).join('');
  if (isValidElement(node)) return flattenText((node.props as { children?: ReactNode }).children);
  return '';
}

// Flat `<option>` children → option list.
function optionsFromChildren(children: ReactNode): SelectOption[] {
  const out: SelectOption[] = [];
  Children.forEach(children, child => {
    if (!isValidElement(child) || child.type !== 'option') return;
    const p = child.props as { value?: string | number; children?: ReactNode; disabled?: boolean; className?: string };
    out.push({ value: String(p.value ?? ''), label: flattenText(p.children), disabled: p.disabled, className: p.className });
  });
  return out;
}

// Case-insensitive substring filter. An empty query keeps the list intact
// (dividers and headers included); a non-empty query drops dividers, which only
// group the full list and read as noise once it is narrowed, and keeps a header
// only ahead of a matching option of its group.
function filterOptions(opts: readonly SelectOption[], raw: string): readonly SelectOption[] {
  const needle = raw.trim().toLowerCase();
  if (!needle) return opts;
  const out: SelectOption[] = [];
  let pending: SelectOption | null = null;
  // Whether the option an attached row hangs off (the last non-attached one) survived.
  let anchorKept = false;
  for (const o of opts) {
    if (o.divider) continue;
    if (o.header) { pending = o; continue; }
    if (o.attached) {
      if (!anchorKept) continue;
    } else {
      // Action rows stay while searching so the way to load more is never hidden.
      anchorKept = Boolean(o.onAction) || o.label.toLowerCase().includes(needle);
      if (!anchorKept) continue;
    }
    if (pending) { out.push(pending); pending = null; }
    out.push(o);
  }
  return out;
}

// Whether the attached action rows ending at `i` hang off the chosen option.
function attachedToChosen(opts: readonly SelectOption[], i: number, value: string): boolean {
  let j = i;
  while (j > 0 && opts[j].attached) j--;
  return !opts[j].attached && !opts[j].onAction && opts[j].value === value;
}

// Whether the option an attached row hangs off is drawn on the grid (as a full-height row) rather than as a plain one.
function ownerHasCells(opts: readonly SelectOption[], i: number): boolean {
  let j = i;
  while (j > 0 && opts[j].attached) j--;
  return Boolean(opts[j].cells || opts[j].note);
}

// Dividers, headers and disabled options are never focusable or selectable.
function selectable(o: SelectOption): boolean {
  return !o.disabled && !o.divider && !o.header;
}
function firstEnabled(opts: readonly SelectOption[]): number {
  return opts.findIndex(selectable);
}
function lastEnabled(opts: readonly SelectOption[]): number {
  for (let i = opts.length - 1; i >= 0; i--) if (selectable(opts[i])) return i;
  return -1;
}
// Next enabled index wrapping in `dir`; returns `from` if none other is enabled.
function nextEnabled(opts: readonly SelectOption[], from: number, dir: 1 | -1): number {
  if (opts.length === 0) return -1;
  let i = from;
  for (let step = 0; step < opts.length; step++) {
    i = (i + dir + opts.length) % opts.length;
    if (selectable(opts[i])) return i;
  }
  return from;
}

// Text that ellipsizes in its box, with the full text in a tooltip only while it is cut.
function TruncText({ text, className, heading }: { text: string; className?: string; heading?: string }) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = () => setCut(el.scrollWidth > el.clientWidth + 1);
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text]);
  return (
    <HoverTooltip body={cut ? text : undefined}>
      <span ref={ref} className={className}>
        {/* The heading row is hidden from assistive tech, so each cell names its own column. */}
        {heading && <span className={styles.srOnly}>{`${heading}: `}</span>}
        {text}
      </span>
    </HoverTooltip>
  );
}

// One option on the grid: label with its badge, then a cell per column or one note across them.
function GridCells({ opt, count, headings }: { opt: SelectOption; count: number; headings: readonly string[] }) {
  return (
    <>
      <span className={styles.gridName}>
        <TruncText text={opt.label} className={styles.gridNameText} />
        {opt.badge}
      </span>
      {opt.note ? <TruncText text={opt.note} className={classNames(styles.gridCell, styles.gridNote)} /> : (
        Array.from({ length: count }, (_, i) => {
          const cell = opt.cells?.[i];
          return cell ? <TruncText key={i} text={cell} className={styles.gridCell} heading={headings[i + 1]} /> : <span key={i} />;
        })
      )}
    </>
  );
}

interface MenuCoords { top: number; left: number; width: number; maxHeight: number; scale: number; }

export function Select({
  value, onChange, options, children, disabled,
  ariaLabel, className, accentValue, placeholder, height, menuAlign,
  triggerIconOnly, leadingAction, trailingAction, renderValue, grid,
}: SelectProps) {
  const { t } = useTranslation();
  const resolved = options ? options : optionsFromChildren(children);
  const selectedIndex = resolved.findIndex(o => !o.header && !o.divider && !o.onAction && o.value === value);
  const selectedLabel = selectedIndex >= 0 ? resolved[selectedIndex].label : '';
  const selectedWarning = selectedIndex >= 0 && !!resolved[selectedIndex].warning;
  const selectedIcon = selectedWarning ? <AlertTriangle size={14} aria-hidden /> : selectedIndex >= 0 ? resolved[selectedIndex].icon : undefined;
  const showPlaceholder = selectedIndex < 0 && placeholder != null;
  const cellCount = grid ? grid.headings.length - 1 : 0;
  const gridStyle = grid ? ({ '--select-cols': `${grid.columns} var(--select-action-w)` } as React.CSSProperties) : undefined;

  // Offer the search field only where a mouse is in use (a keyboard goes with it)
  // and once the list is long enough to be worth typing through.
  const pointerSearch = useHasMousePointer();
  const searchEnabled =
    !grid && pointerSearch && resolved.filter(o => !o.divider && !o.header && !o.onAction).length >= SEARCH_MIN_OPTIONS;

  const portalRoot = usePortalRoot();
  const wrapperRef = useRef<HTMLSpanElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  // menuRef is the portaled box (search field + list); listRef is the scrolling
  // option list inside it. Positioning sizes the box; scrolling and per-option
  // measurement target the list.
  const menuRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const typeahead = useRef({ buffer: '', time: 0 });
  const pendingOpenScroll = useRef(false);
  // Pinned menu width for the current open session so filtering does not resize
  // the box as the list narrows. Reset on every open/close.
  const openWidthRef = useRef<number | null>(null);
  const menuAlignRef = useRef(menuAlign);
  menuAlignRef.current = menuAlign;
  // Focus lands once per open, after the menu is visible. Reset on open/close.
  const didFocusRef = useRef(false);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<MenuCoords | null>(null);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [query, setQuery] = useState('');

  // The options the menu currently renders: filtered while a query is present,
  // the full list otherwise. activeIndex indexes into this.
  const visible = searchEnabled ? filterOptions(resolved, query) : resolved;

  const baseId = useId();
  const listboxId = `${baseId}-listbox`;
  const optionId = (i: number) => `${baseId}-opt-${i}`;
  const activeDescendant = activeIndex >= 0 ? optionId(activeIndex) : undefined;

  // Anchor the menu under the trigger, flipping above when there's more room
  // there, and cap its height to the chosen side so a long list scrolls inside
  // the viewport instead of off-screen.
  //
  // The trigger may sit inside a panel surface that scales its chrome - some
  // do it with a transform, the editor sheet and immersive overlay with zoom.
  // The menu is portaled to <body>, outside either, so left alone it renders
  // at base size and its text looks tiny next to the trigger. Measure the
  // applied scale (rendered rect width / layout offsetWidth, which reads the
  // factor under both mechanisms) and re-apply it to the menu so its text
  // matches the trigger 1:1 (see WidgetContextMenu). The menu is
  // sized in base px and scaled, so positions stay in real screen px.
  const reposition = useCallback(() => {
    const trigger = triggerRef.current;
    const menu = menuRef.current;
    const list = listRef.current;
    if (!trigger || !menu || !list) return;
    const r = trigger.getBoundingClientRect();
    const baseWidth = trigger.offsetWidth || r.width;
    const scale = baseWidth > 0 ? r.width / baseWidth : 1;
    const maxWidth = Math.max(baseWidth, Math.min(MAX_MENU_WIDTH, (window.innerWidth - 2 * MARGIN) / scale));
    // Size the menu to its widest option, floored at the trigger width and
    // capped at MAX_MENU_WIDTH and the viewport (all base px, since the menu
    // carries the panel-zoom transform), then pin that width for the session so
    // filtering does not reflow the box. Options clip (overflow:hidden) so
    // labels past the cap ellipsize, but that clip shrinks the menu's
    // max-content below the label width; neutralize it while measuring so the
    // menu sizes to the full widest label, then add a small pad. offsetWidth is
    // the unscaled layout box.
    let width = openWidthRef.current;
    if (width == null && grid) {
      // A grid menu is as wide as its bar, so the columns line up.
      width = baseWidth;
      menu.style.width = `${width}px`;
      openWidthRef.current = width;
    } else if (width == null) {
      const optionEls = Array.from(list.children) as HTMLElement[];
      for (const o of optionEls) o.style.overflow = 'visible';
      // Descriptions wrap to the menu width the labels set; they never size it.
      const descEls = Array.from(list.querySelectorAll<HTMLElement>('[data-option-description]'));
      for (const d of descEls) d.style.display = 'none';
      menu.style.width = 'max-content';
      menu.style.minWidth = `${baseWidth}px`;
      menu.style.maxWidth = `${maxWidth}px`;
      const measured = menu.offsetWidth;
      for (const o of optionEls) o.style.overflow = '';
      for (const d of descEls) d.style.display = '';
      width = Math.min(maxWidth, measured + MENU_WIDTH_PAD);
      menu.style.width = `${width}px`;
      menu.style.minWidth = '';
      menu.style.maxWidth = '';
      openWidthRef.current = width;
    } else {
      menu.style.width = `${width}px`;
    }
    const visualWidth = width * scale;
    const spaceBelow = window.innerHeight - r.bottom - MARGIN;
    const spaceAbove = r.top - MARGIN;
    const placeBelow = spaceBelow >= spaceAbove;
    const avail = Math.max(MIN_MENU_HEIGHT, (placeBelow ? spaceBelow : spaceAbove) - GAP);
    // The list is the scroller (the search field stays pinned above it), so
    // measure its full content height (scrollHeight ignores the max-height clip)
    // plus the non-list chrome (padding, border, search field), which is stable
    // whether or not the list is currently constrained. Unscaled; visual =
    // * scale.
    const chrome = menu.offsetHeight - list.offsetHeight;
    const naturalHeight = chrome + list.scrollHeight;
    const visualHeight = Math.min(naturalHeight * scale, avail);
    const top = placeBelow ? r.bottom + GAP : r.top - GAP - visualHeight;
    const maxLeft = window.innerWidth - visualWidth - MARGIN;
    const preferredLeft = menuAlignRef.current === 'end' ? r.right - visualWidth : r.left;
    const left = Math.max(Math.min(MARGIN, maxLeft), Math.min(preferredLeft, maxLeft));
    const clampedTop = Math.max(MARGIN, Math.min(top, window.innerHeight - visualHeight - MARGIN));
    setCoords({ top: clampedTop, left, width, maxHeight: visualHeight / scale, scale });
    // grid is fixed for the life of the control; reading it here keeps reposition stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const close = useCallback((refocus = false) => {
    setOpen(false);
    setCoords(null);
    setQuery('');
    openWidthRef.current = null;
    didFocusRef.current = false;
    if (refocus) triggerRef.current?.focus();
  }, []);

  const openMenu = () => {
    setQuery('');
    openWidthRef.current = null;
    didFocusRef.current = false;
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : firstEnabled(resolved));
    pendingOpenScroll.current = true;
    setOpen(true);
  };

  const commit = (next: string) => {
    onChange(next);
    close(true);
  };

  // Choice rows commit and close; action rows only run their action.
  const activate = (opt: SelectOption) => {
    if (opt.noRep && getInputSource() === 'rep') return;
    if (opt.onAction) {
      if (!opt.busy) opt.onAction();
      return;
    }
    commit(opt.value);
  };

  // Options replaced in place while open (an action row swapped for the loaded
  // list): re-measure the width and move the active row back to the selected
  // value, or to none while searching, so Enter cannot commit a row the user
  // never moved to. Keyed on a content signature so a same-count swap counts.
  const optionSignature = resolved.map(o => `${o.onAction ? `a${o.label}` : 'o'}${o.header ? 'h' : ''}${o.value}`).join('|');
  const prevSignature = useRef(optionSignature);
  useLayoutEffect(() => {
    if (open && prevSignature.current !== optionSignature) {
      openWidthRef.current = null;
      setActiveIndex(query.trim() ? -1 : selectedIndex);
      reposition();
    }
    prevSignature.current = optionSignature;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reacts to the option content only
  }, [open, optionSignature]);

  // Render the menu hidden first so its content size is measurable, then fit
  // width, cap height, and position. Re-fit when the visible count changes so
  // filtering re-clamps the height and flip side.
  useLayoutEffect(() => {
    if (open) reposition();
  }, [open, reposition, visible.length]);

  // Focus the search field (or the list when there is none) once the menu is
  // visible - coords set means reposition has run and cleared the initial
  // visibility:hidden, so .focus() actually takes. Guarded to fire once per
  // open so filtering (which re-runs reposition) doesn't yank the caret.
  useLayoutEffect(() => {
    if (!open || !coords || didFocusRef.current) return;
    didFocusRef.current = true;
    (searchEnabled ? inputRef.current : listRef.current)?.focus();
  }, [open, coords, searchEnabled]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const t = e.target as Node;
      const onAction = (t as Element).closest?.(`.${styles.leadingAction}, .${styles.trailingAction}`);
      if (!onAction && (wrapperRef.current?.contains(t) || menuRef.current?.contains(t))) return;
      close();
    };
    // Capture scroll also fires for the list's own overflow scrolling, which
    // doesn't move the trigger; only reposition on scrolls outside the menu.
    const onScroll = (e: Event) => { if (!menuRef.current?.contains(e.target as Node)) reposition(); };
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', reposition);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', reposition);
    };
  }, [open, close, reposition]);

  // On open, once reposition has sized the menu (coords set), center the
  // selected option. scrollIntoView/nearest can't do this at open time: the
  // list is briefly full-height (nothing overflows) until maxHeight lands, and
  // the nav effect below doesn't depend on coords so it never re-fires. Layout
  // effect so scrollTop commits before paint.
  useLayoutEffect(() => {
    if (!open || !coords || !pendingOpenScroll.current) return;
    pendingOpenScroll.current = false;
    const list = listRef.current;
    const target = activeIndex >= 0 ? activeIndex : selectedIndex;
    const el = target >= 0 ? (list?.children[target] as HTMLElement | undefined) : undefined;
    if (list && el) list.scrollTop = Math.max(0, el.offsetTop - (list.clientHeight - el.offsetHeight) / 2);
  }, [open, coords, activeIndex, selectedIndex]);

  // Keep the active option visible during keyboard nav (minimal scroll).
  useEffect(() => {
    if (!open || activeIndex < 0) return;
    (listRef.current?.children[activeIndex] as HTMLElement | undefined)?.scrollIntoView({ block: 'nearest' });
  }, [open, activeIndex]);

  const onTriggerKeyDown = (e: ReactKeyboardEvent) => {
    if (disabled) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!open) openMenu();
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      close(true);
    }
  };

  // Arrow/Enter/Escape drive the list; typing and caret keys (Home/End) fall
  // through to the input so the query edits normally.
  const onInputKeyDown = (e: ReactKeyboardEvent) => {
    switch (e.key) {
      case 'ArrowDown': e.preventDefault(); setActiveIndex(i => nextEnabled(visible, i, 1)); break;
      case 'ArrowUp': e.preventDefault(); setActiveIndex(i => nextEnabled(visible, i, -1)); break;
      case 'Enter': {
        e.preventDefault();
        const opt = visible[activeIndex];
        if (opt && selectable(opt)) activate(opt);
        break;
      }
      case 'Escape': e.preventDefault(); close(true); break;
      case 'Tab': close(); break;
    }
  };

  const onInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const q = e.target.value;
    setQuery(q);
    const next = filterOptions(resolved, q);
    setActiveIndex(q.trim() ? firstEnabled(next) : (selectedIndex >= 0 ? selectedIndex : firstEnabled(next)));
  };

  const onMenuKeyDown = (e: ReactKeyboardEvent) => {
    switch (e.key) {
      case 'ArrowDown': e.preventDefault(); setActiveIndex(i => nextEnabled(visible, i, 1)); break;
      case 'ArrowUp': e.preventDefault(); setActiveIndex(i => nextEnabled(visible, i, -1)); break;
      case 'Home': e.preventDefault(); setActiveIndex(firstEnabled(visible)); break;
      case 'End': e.preventDefault(); setActiveIndex(lastEnabled(visible)); break;
      case 'Enter':
      case ' ': {
        e.preventDefault();
        const opt = visible[activeIndex];
        if (opt && selectable(opt)) activate(opt);
        break;
      }
      case 'Escape': e.preventDefault(); close(true); break;
      case 'Tab': close(); break;
      default:
        if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
          const now = Date.now();
          const ta = typeahead.current;
          ta.buffer = (now - ta.time > TYPEAHEAD_RESET_MS ? '' : ta.buffer) + e.key.toLowerCase();
          ta.time = now;
          const match = visible.findIndex(o => selectable(o) && o.label.toLowerCase().startsWith(ta.buffer));
          if (match >= 0) setActiveIndex(match);
        }
    }
  };

  return (
    <span ref={wrapperRef} className={classNames(styles.wrapper, grid && styles.gridWrapper, triggerIconOnly && styles.iconOnly, !!leadingAction && styles.hasLeading, !!trailingAction && !triggerIconOnly && styles.hasTrailing, selectedWarning && styles.warningWrapper, className)}>
      {/* Before the trigger so tab order matches the left-to-right look. */}
      {!!leadingAction && <span className={styles.leadingAction}>{leadingAction}</span>}
      <HoverTooltip body={triggerIconOnly && selectedIcon && selectedLabel ? selectedLabel : undefined}>
        <button
          ref={triggerRef}
          type="button"
          className={classNames(styles.trigger, grid && styles.gridTrigger)}
          style={height != null ? { height } : undefined}
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listboxId : undefined}
          aria-label={ariaLabel}
          onClick={() => { if (disabled) return; if (open) close(); else openMenu(); }}
          onKeyDown={onTriggerKeyDown}
        >
          <span
            className={classNames(styles.value, accentValue && styles.accentValue, showPlaceholder && styles.placeholder, selectedWarning && styles.warningValue, grid && selectedIndex >= 0 && styles.gridValue)}
            style={gridStyle}
          >
            {grid && selectedIndex >= 0 ? <GridCells opt={resolved[selectedIndex]} count={cellCount} headings={grid.headings} /> : renderValue && selectedIndex >= 0 ? renderValue(resolved[selectedIndex]) : (
              <>
                {!showPlaceholder && selectedIcon && <span className={styles.optionIcon} aria-hidden="true">{selectedIcon}</span>}
                {showPlaceholder ? placeholder : (triggerIconOnly && selectedIcon ? null : selectedLabel)}
              </>
            )}
          </span>
        </button>
      </HoverTooltip>
      {!!trailingAction && !triggerIconOnly && <span className={styles.trailingAction}>{trailingAction}</span>}
      {!triggerIconOnly && (
        <ChevronDown
          className={styles.chevron}
          size={grid ? 16 : 14}
          strokeWidth={2}
          // eslint-disable-next-line i18next/no-literal-string -- decorative-icon aria flag
          aria-hidden="true"
        />
      )}
      {open && createPortal(
        <div
          ref={menuRef}
          className={classNames(styles.menu, grid && styles.gridMenu)}
          data-select-menu=""
          data-skin-part="surface"
          style={{
            ...gridStyle,
            position: 'fixed',
            top: coords?.top ?? 0,
            left: coords?.left ?? 0,
            width: coords?.width,
            maxHeight: coords?.maxHeight,
            // Match the trigger's transform scale (it's inside the panel zoom;
            // the menu is portaled out of it). Origin top-left so the box grows
            // from the anchor point computed in screen px.
            transform: coords ? `scale(${coords.scale})` : undefined,
            transformOrigin: 'top left',
            visibility: coords ? 'visible' : 'hidden',
          }}
        >
          {grid && (
            <div className={styles.gridHead} aria-hidden="true">
              {grid.headings.map((heading, i) => <span key={i}>{heading}</span>)}
              <span />
            </div>
          )}
          {searchEnabled && (
            <div className={styles.searchRow}>
              <Search
                className={styles.searchIcon}
                size={14}
                strokeWidth={2}
                aria-hidden="true"
              />
              <input
                ref={inputRef}
                type="text"
                className={styles.searchInput}
                role="combobox"
                aria-expanded
                aria-controls={listboxId}
                aria-autocomplete="list"
                aria-activedescendant={activeDescendant}
                aria-label={t('select.searchAria')}
                placeholder={t('select.searchPlaceholder')}
                value={query}
                onChange={onInputChange}
                onKeyDown={onInputKeyDown}
                autoComplete="off"
                spellCheck={false}
                // Minimal intrinsic width so the field doesn't inflate the menu's
                // max-content sizing; flex:1 grows it to fill the row.
                size={1}
              />
            </div>
          )}
          <ul
            ref={listRef}
            id={listboxId}
            role="listbox"
            tabIndex={-1}
            aria-label={ariaLabel}
            aria-activedescendant={activeDescendant}
            className={styles.list}
            onKeyDown={onMenuKeyDown}
          >
            {visible.length === 0 ? (
              // Not an option row - kept out of the listbox a11y semantics.
              <li className={styles.noResults} role="presentation">{t('select.noResults')}</li>
            ) : (
              visible.map((opt, i) => opt.header ? (
                <li key={`${opt.label}-${i}`} role="presentation" className={styles.header}>{opt.label}</li>
              ) : opt.divider ? (
                // Structural rule, removed from the a11y tree so it isn't
                // announced as an empty option.
                <li key={`${opt.value}-${i}`} className={styles.divider} aria-hidden="true" />
              ) : (
                <li
                  key={`${opt.value}-${i}`}
                  id={optionId(i)}
                  role="option"
                  aria-selected={!opt.onAction && opt.value === value}
                  aria-disabled={opt.disabled || undefined}
                  data-assist-no-rep={opt.noRep ? '' : undefined}
                  aria-busy={opt.busy || undefined}
                  aria-label={opt.busy && opt.onAction ? (opt.busyLabel ?? opt.label) : undefined}
                  aria-describedby={opt.onAction ? (opt.hint ? `${optionId(i)}-hint` : undefined) : opt.description ? `${optionId(i)}-desc` : undefined}
                  className={classNames(
                    styles.option,
                    opt.className,
                    i === activeIndex && styles.active,
                    !opt.onAction && opt.value === value && styles.selected,
                    opt.disabled && styles.optionDisabled,
                    opt.warning && styles.warningOption,
                    opt.fontFamily && styles.fontOption,
                    opt.onAction && styles.actionOption,
                    opt.rowAction && !opt.onAction && !opt.disabled && styles.hasRowAction,
                    opt.attached && styles.attached,
                    grid && !opt.onAction && (opt.cells || opt.note ? styles.gridOption : styles.gridPlain),
                    grid && opt.attached && styles.gridAttached,
                    grid && opt.attached && !ownerHasCells(visible, i) && styles.gridAttachedPlain,
                    opt.attached && attachedToChosen(visible, i, value) && styles.attachedChosen,
                    visible[i + 1]?.attached && (opt.attached ? attachedToChosen(visible, i, value) : !opt.onAction && opt.value === value) && styles.hasAttached,
                  )}
                  style={opt.fontFamily ? { fontFamily: opt.fontFamily } : undefined}
                  onPointerEnter={() => { if (!opt.disabled) setActiveIndex(i); }}
                  onClick={() => { if (!opt.disabled) activate(opt); }}
                >
                  {opt.onAction ? (
                    // The row stays the listbox option (keyboard and aria); the visual is the
                    // shared Button look on a span, since a real button cannot nest in an option.
                    <HoverTooltip body={opt.hint}>
                      <span className={classNames(buttonStyles.button, buttonStyles[opt.attached ? 'size-sm' : 'size-md'], buttonStyles['tone-neutral'], styles.actionButton, i === activeIndex && styles.actionButtonActive, opt.busy && styles.actionButtonBusy)}>
                        {opt.busy && <span className={styles.actionSpinner} aria-hidden="true"><Spinner size={14} /></span>}
                        <span className={styles.actionLabel}>{opt.label}</span>
                      </span>
                    </HoverTooltip>
                  ) : null}
                  {opt.onAction && opt.hint && <span id={`${optionId(i)}-hint`} className={styles.srOnly} aria-hidden="true">{opt.hint}</span>}
                  {grid && !opt.onAction && (opt.cells || opt.note) && <GridCells opt={opt} count={cellCount} headings={grid.headings} />}
                  {!opt.onAction && !(grid && (opt.cells || opt.note)) && (opt.warning || opt.icon) && (
                    <span className={styles.optionIcon} aria-hidden="true">{opt.warning ? <AlertTriangle size={14} aria-hidden /> : opt.icon}</span>
                  )}
                  {opt.onAction || (grid && (opt.cells || opt.note)) ? null : opt.description ? (
                    <span className={styles.optionText}>
                      <span>{opt.label}</span>
                      <span id={`${optionId(i)}-desc`} data-option-description="true" className={styles.optionDescription}>{opt.description}</span>
                    </span>
                  ) : opt.label}
                  {opt.rowAction && !opt.onAction && !opt.disabled && (
                    <HoverTooltip body={opt.rowAction.label}>
                      <span
                        className={styles.rowAction}
                        aria-hidden="true"
                        onClick={(e) => {
                          e.stopPropagation();
                          const action = opt.rowAction;
                          close(true);
                          action?.onSelect();
                        }}
                      >
                        {opt.rowAction.icon}
                      </span>
                    </HoverTooltip>
                  )}
                </li>
              ))
            )}
          </ul>
        </div>,
        portalRoot,
      )}
    </span>
  );
}
