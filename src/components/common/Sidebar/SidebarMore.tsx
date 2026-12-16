import { useCallback, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import classNames from 'classnames';
import { Ellipsis } from 'lucide-react';
import { DndContext, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { restrictToParentElement, restrictToVerticalAxis } from '@dnd-kit/modifiers';
import { CSS } from '@dnd-kit/utilities';
import { useReadOnly } from '../../../lib/readOnlyContext';
import { HoverTooltip } from '../HoverTooltip/HoverTooltip';
import { Popover } from '../Popover/Popover';
import sidebarStyles from './Sidebar.module.scss';
import styles from './SidebarMore.module.scss';

export interface SidebarMoreItem {
  readonly key: string;
  readonly label: string;
  readonly icon: ReactNode;
}

interface SidebarMoreProps {
  items: readonly SidebarMoreItem[];
  activeKey: string;
  compact: boolean;
  label: string;
  onSelect: (key: string) => void;
  onItemContextMenu?: (key: string, event: MouseEvent) => void;
  // Fires with the new order after a drag. When omitted, entries are not sortable.
  onReorder?: (keys: string[]) => void;
}

interface EntryProps {
  item: SidebarMoreItem;
  active: boolean;
  sortable: boolean;
  onClick: () => void;
  onContextMenu?: (event: MouseEvent) => void;
}

function MenuEntry({ item, active, sortable, onClick, onContextMenu }: EntryProps) {
  const readOnly = useReadOnly();
  // Only the pointer listeners: dnd-kit's button role, tab stop and keyboard
  // drag description would override the menuitem semantics.
  const { listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: item.key, disabled: !sortable || readOnly });
  return (
    <button
      ref={setNodeRef}
      type="button"
      {...(readOnly ? {} : listeners)}
      role="menuitem"
      tabIndex={-1}
      data-assist-allow="true"
      data-menu-key={item.key}
      aria-current={active ? 'page' : undefined}
      className={classNames(styles.entry, { [styles.entryActive]: active, [styles.entryDragging]: isDragging })}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      onClick={onClick}
      onContextMenu={readOnly ? undefined : onContextMenu}
    >
      <span className={styles.entryIcon} aria-hidden>{item.icon}</span>
      <span className={styles.entryLabel}>{item.label}</span>
    </button>
  );
}

// The "More" row under the pinned apps: opens a menu beside the sidebar with every
// unpinned app. The row wears the active state while the current page is one of them.
export function SidebarMore({ items, activeKey, compact, label, onSelect, onItemContextMenu, onReorder }: SidebarMoreProps) {
  const [open, setOpen] = useState(false);
  // A distance threshold keeps a plain click a navigation. No KeyboardSensor:
  // arrow keys move focus between menu entries.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const keys = items.map(item => item.key);
  const handleDragEnd = ({ active: dragged, over }: DragEndEvent) => {
    if (!over || !onReorder) return;
    const from = keys.indexOf(String(dragged.id));
    const to = keys.indexOf(String(over.id));
    if (from < 0 || to < 0 || from === to) return;
    onReorder(arrayMove(keys, from, to));
  };
  const anchorRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const active = items.some(item => item.key === activeKey);

  const menuItems = () => Array.from(listRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);

  // The portaled popover stays hidden until measured, and a hidden element cannot take focus.
  const focusFirst = () => {
    const entries = menuItems();
    (entries.find(el => el.dataset.menuKey === activeKey) ?? entries[0])?.focus();
  };

  const close = useCallback((event?: Event) => {
    setOpen(false);
    if (event?.type === 'keydown') triggerRef.current?.focus();
  }, []);

  const onMenuKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const entries = menuItems();
    const at = entries.indexOf(document.activeElement as HTMLElement);
    const focusAt = (i: number) => { e.preventDefault(); entries[(i + entries.length) % entries.length]?.focus(); };
    switch (e.key) {
      case 'ArrowDown': focusAt(at + 1); break;
      case 'ArrowUp': focusAt(at < 0 ? entries.length - 1 : at - 1); break;
      case 'Home': focusAt(0); break;
      case 'End': focusAt(entries.length - 1); break;
      case 'Tab':
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
        break;
    }
  };

  if (items.length === 0) return null;

  const trigger = (
    <button
      ref={triggerRef}
      type="button"
      className={classNames(sidebarStyles.item, {
        [sidebarStyles.active]: active || open,
        [sidebarStyles.itemCompact]: compact,
      })}
      onClick={() => setOpen(o => !o)}
      data-assist-allow="true"
      aria-haspopup="menu"
      aria-expanded={open}
      aria-label={compact ? label : undefined}
    >
      <span className={sidebarStyles.icon}><Ellipsis size={18} aria-hidden /></span>
      {!compact && <span className={sidebarStyles.label}>{label}</span>}
    </button>
  );

  return (
    <div ref={anchorRef} className={styles.anchor}>
      {compact ? <HoverTooltip body={label} side="right">{trigger}</HoverTooltip> : trigger}
      <Popover
        open={open}
        onClose={close}
        anchorRef={anchorRef}
        placement="right-start"
        role="menu"
        ariaLabel={label}
        className={styles.menu}
        portal
        onPositioned={focusFirst}
      >
        <div ref={listRef} className={styles.list} onKeyDown={onMenuKeyDown}>
          <DndContext
            sensors={sensors}
            modifiers={[restrictToVerticalAxis, restrictToParentElement]}
            onDragEnd={handleDragEnd}
          >
            <SortableContext items={keys} strategy={verticalListSortingStrategy}>
              {items.map(item => (
                <MenuEntry
                  key={item.key}
                  item={item}
                  active={item.key === activeKey}
                  sortable={Boolean(onReorder)}
                  onClick={() => { setOpen(false); triggerRef.current?.focus(); onSelect(item.key); }}
                  onContextMenu={onItemContextMenu ? (e) => { e.preventDefault(); onItemContextMenu(item.key, e); } : undefined}
                />
              ))}
            </SortableContext>
          </DndContext>
        </div>
      </Popover>
    </div>
  );
}
