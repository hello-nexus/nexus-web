import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PaneExpandButton, PaneStrip, PaneStripItem, PaneStripList, PaneTitleButton, usePaneToggleFocus } from './PaneCollapse';

describe('PaneCollapse', () => {
  it('collapses from the expanded title button', () => {
    const onCollapse = vi.fn();
    render(<PaneTitleButton title="Devices" onCollapse={onCollapse} />);
    const btn = screen.getByRole('button', { name: 'Devices' });
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(btn);
    expect(onCollapse).toHaveBeenCalledTimes(1);
  });

  it('expands from the pane icon button, named by the title, and points at the region', () => {
    const onExpand = vi.fn();
    render(<PaneExpandButton icon={<svg />} title="Devices" label="Devices, 7" controls="pane" onExpand={onExpand} />);
    const btn = screen.getByRole('button', { name: 'Devices, 7' });
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(btn.getAttribute('aria-controls')).toBe('pane');
    fireEvent.click(btn);
    expect(onExpand).toHaveBeenCalledTimes(1);
  });

  it('shows the count above its children and holds no toggle itself', () => {
    render(<PaneStrip count={7}><div data-testid="extra" /></PaneStrip>);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('7')).toBeTruthy();
  });

  it('makes each square a button that reports its pick and its selected state', () => {
    const onSelect = vi.fn();
    render(<PaneStripList label="Devices"><PaneStripItem label="Fan A" tooltip="Fan A" selected onSelect={onSelect}><span /></PaneStripItem></PaneStripList>);
    const square = screen.getByRole('button', { name: 'Fan A' });
    expect(square.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(square);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  function Harness({ startCollapsed }: { startCollapsed: boolean }) {
    const [collapsed, setCollapsed] = useState(startCollapsed);
    const focus = usePaneToggleFocus();
    return collapsed
      ? <PaneExpandButton icon={<svg />} title="Devices" buttonRef={focus.claim} onExpand={() => { focus.request(); setCollapsed(false); }} />
      : <PaneTitleButton title="Devices" buttonRef={focus.claim} onCollapse={() => { focus.request(); setCollapsed(true); }} />;
  }

  it('moves focus to the counterpart button after a toggle, and never on mount', () => {
    render(<Harness startCollapsed />);
    expect(document.activeElement).toBe(document.body);
    fireEvent.click(screen.getByRole('button', { name: 'Devices' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Devices' }));
    expect(screen.getByRole('button', { name: 'Devices' }).getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Devices' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Devices' }));
    expect(screen.getByRole('button', { name: 'Devices' }).getAttribute('aria-expanded')).toBe('false');
  });

  it('leaves focus alone after a pointer toggle', () => {
    render(<Harness startCollapsed />);
    fireEvent.click(screen.getByRole('button', { name: 'Devices' }), { detail: 1 });
    expect(screen.getByRole('button', { name: 'Devices' }).getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(document.body);
  });
});
