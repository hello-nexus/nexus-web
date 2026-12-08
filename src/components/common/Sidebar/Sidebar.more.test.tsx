import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Sidebar } from './Sidebar';
import type { ServiceState } from '../../../hooks/useServiceState';

const SERVICE_STATE: ServiceState = { cooling: null, lighting: null, panel: null };
const ITEMS = [{ key: 'monitoring', label: 'Monitoring', icon: null }];
const MORE = [
  { key: 'clock', label: 'Clock', icon: null },
  { key: 'steam', label: 'Steam', icon: null },
  { key: 'weather', label: 'Weather', icon: null },
];

function renderSidebar(props: Partial<Parameters<typeof Sidebar>[0]> = {}) {
  return render(
    <Sidebar
      items={ITEMS}
      active="monitoring"
      onChange={vi.fn()}
      sectionLabel="Apps"
      serviceState={SERVICE_STATE}
      moreItems={MORE}
      moreLabel="More"
      {...props}
    />,
  );
}

const trigger = () => screen.getByRole('button', { name: 'More' });
const openMenu = async () => {
  fireEvent.click(trigger());
  await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Clock' })).toHaveFocus());
};

describe('Sidebar More menu', () => {
  it('renders no More row without overflow entries', () => {
    renderSidebar({ moreItems: [] });
    expect(screen.queryByRole('button', { name: 'More' })).not.toBeInTheDocument();
  });

  it('lists nothing until opened, and no overflow row sits in the sidebar', () => {
    renderSidebar();
    expect(trigger()).toHaveAttribute('aria-haspopup', 'menu');
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(document.querySelector('[data-sidebar-row-key="clock"]')).toBeNull();
  });

  it('renders the recent app as a row between the pinned rows and More, outside the menu', () => {
    const onChange = vi.fn();
    renderSidebar({ onChange, recentItems: [{ key: 'frames', label: 'Frames', icon: null }] });
    const row = document.querySelector<HTMLElement>('[data-sidebar-row-key="frames"]');
    expect(row).toHaveAttribute('data-sidebar-recent', 'true');
    expect(row?.parentElement?.parentElement?.previousElementSibling).toHaveAttribute('aria-hidden', 'true');
    const monitoring = document.querySelector('[data-sidebar-row-key="monitoring"]')!;
    expect(monitoring.compareDocumentPosition(row!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(row!.compareDocumentPosition(trigger()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(row!);
    expect(onChange).toHaveBeenCalledWith('frames');
  });

  it('opens a menu listing every overflow entry and moves focus into it', async () => {
    renderSidebar();
    await openMenu();
    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(screen.getAllByRole('menuitem').map(el => el.textContent)).toEqual(['Clock', 'Steam', 'Weather']);
  });

  it('arrow keys, Home and End move between entries, wrapping at the ends', async () => {
    renderSidebar();
    await openMenu();
    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Clock' }), { key: 'ArrowDown' });
    expect(screen.getByRole('menuitem', { name: 'Steam' })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Steam' }), { key: 'End' });
    expect(screen.getByRole('menuitem', { name: 'Weather' })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Weather' }), { key: 'ArrowDown' });
    expect(screen.getByRole('menuitem', { name: 'Clock' })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Clock' }), { key: 'ArrowUp' });
    expect(screen.getByRole('menuitem', { name: 'Weather' })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Weather' }), { key: 'Home' });
    expect(screen.getByRole('menuitem', { name: 'Clock' })).toHaveFocus();
  });

  it('selecting an entry navigates and closes the menu', async () => {
    const onChange = vi.fn();
    renderSidebar({ onChange });
    await openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Weather' }));
    expect(onChange).toHaveBeenCalledWith('weather');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('choosing an entry returns focus to More', async () => {
    renderSidebar();
    await openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Steam' }));
    expect(trigger()).toHaveFocus();
  });

  it('Escape closes the menu and returns focus to More', async () => {
    renderSidebar();
    await openMenu();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger()).toHaveFocus();
  });

  it('a press outside closes the menu', async () => {
    renderSidebar();
    await openMenu();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('Tab closes the menu and leaves focus on More', async () => {
    renderSidebar();
    await openMenu();
    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Clock' }), { key: 'Tab' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger()).toHaveFocus();
  });

  it('More shows as selected while its menu is open', async () => {
    renderSidebar();
    expect(trigger().className).not.toMatch(/active/);
    await openMenu();
    expect(trigger().className).toMatch(/active/);
    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Clock' }), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    expect(trigger().className).not.toMatch(/active/);
  });

  it('More is active only while the open page is an overflow entry, and that entry is marked', async () => {
    const { unmount } = renderSidebar();
    expect(trigger().className).not.toMatch(/active/);
    unmount();
    renderSidebar({ active: 'steam' });
    expect(trigger().className).toMatch(/active/);
    await act(async () => { fireEvent.click(trigger()); });
    await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Steam' })).toHaveFocus());
    expect(screen.getByRole('menuitem', { name: 'Steam' })).toHaveAttribute('aria-current', 'page');
  });

  it('collapsed: the row is icon-only, named for assistive tech, and still opens the menu', async () => {
    renderSidebar({ compact: true });
    expect(trigger()).toHaveAttribute('aria-label', 'More');
    expect(trigger()).not.toHaveTextContent('More');
    await openMenu();
    expect(screen.getAllByRole('menuitem')).toHaveLength(3);
  });

  it('sortable mode keeps the More row after the pinned rows', () => {
    renderSidebar({ onArrange: vi.fn() });
    expect(trigger()).toBeInTheDocument();
    expect(document.querySelector('[data-sidebar-running-separator]')).toBeNull();
  });

  it('the recent row is sortable and its separator is an aria-hidden sortable slot', () => {
    renderSidebar({ onArrange: vi.fn(), recentItems: [{ key: 'frames', label: 'Frames', icon: null }] });
    const row = document.querySelector<HTMLElement>('[data-sidebar-row-key="frames"]')!;
    expect(row).toHaveAttribute('aria-roledescription', 'sortable');
    const sep = row.parentElement!.parentElement!.previousElementSibling!;
    expect(sep).toHaveAttribute('aria-hidden', 'true');
    expect(sep.parentElement).toBe(row.parentElement!.parentElement!.parentElement);
  });

  it('shows the separator above More with no recent row, in every layout', () => {
    for (const props of [{}, { onArrange: vi.fn() }, { compact: true }, { compact: true, onArrange: vi.fn() }]) {
      const { unmount } = renderSidebar(props);
      const sep = document.querySelector('[data-sidebar-recent="true"]')!;
      expect(sep).toHaveAttribute('aria-hidden', 'true');
      expect(sep.compareDocumentPosition(trigger()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      unmount();
    }
  });

  it('renders no separator without More or a recent row', () => {
    for (const onArrange of [undefined, vi.fn()]) {
      renderSidebar({ moreItems: [], onArrange });
      expect(document.querySelector('[data-sidebar-recent="true"]')).toBeNull();
      cleanup();
    }
  });

  it('keeps one separator between the recent row and More when both exist', () => {
    renderSidebar({ recentItems: [{ key: 'frames', label: 'Frames', icon: null }] });
    expect(document.querySelectorAll('[data-sidebar-recent="true"]:not([data-sidebar-row-key])')).toHaveLength(1);
  });
});
