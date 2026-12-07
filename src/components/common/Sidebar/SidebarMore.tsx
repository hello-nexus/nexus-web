import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import classNames from 'classnames';
import { Ellipsis } from 'lucide-react';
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
}

// The "More" row under the pinned apps: opens a menu beside the sidebar with every
// unpinned app. The row wears the active state while the current page is one of them.
export function SidebarMore({ items, activeKey, compact, label, onSelect, onItemContextMenu }: SidebarMoreProps) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const active = items.some(item => item.key === activeKey);

  const menuItems = () => Array.from(listRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);

  // The popover sits hidden until it is measured, and a hidden element cannot take focus,
  // so focus waits one frame.
  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      const entries = menuItems();
      (entries.find(el => el.dataset.menuKey === activeKey) ?? entries[0])?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [open, activeKey]);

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
        [sidebarStyles.active]: active,
        [sidebarStyles.itemCompact]: compact,
      })}
      onClick={() => setOpen(o => !o)}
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
      >
        <div ref={listRef} className={styles.list} onKeyDown={onMenuKeyDown}>
          {items.map(item => (
            <button
              key={item.key}
              type="button"
              role="menuitem"
              tabIndex={-1}
              data-menu-key={item.key}
              aria-current={item.key === activeKey ? 'page' : undefined}
              className={classNames(styles.entry, { [styles.entryActive]: item.key === activeKey })}
              onClick={() => { setOpen(false); onSelect(item.key); }}
              onContextMenu={onItemContextMenu ? (e) => { e.preventDefault(); onItemContextMenu(item.key, e); } : undefined}
            >
              <span className={styles.entryIcon} aria-hidden>{item.icon}</span>
              <span className={styles.entryLabel}>{item.label}</span>
            </button>
          ))}
        </div>
      </Popover>
    </div>
  );
}
