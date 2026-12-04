import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PaneStrip, PaneTitleButton, usePaneToggleFocus } from './PaneCollapse';

describe('PaneCollapse', () => {
  it('collapses from the expanded title button', () => {
    const onCollapse = vi.fn();
    render(<PaneTitleButton title="Devices" onCollapse={onCollapse} />);
    const btn = screen.getByRole('button', { name: 'Devices' });
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(btn);
    expect(onCollapse).toHaveBeenCalledTimes(1);
  });

  it('expands from the strip, shows the count and no title text, and keeps its children out of the toggle', () => {
    const onExpand = vi.fn();
    render(<PaneStrip icon={<svg />} title="Devices" count={7} onExpand={onExpand}><div data-testid="extra" /></PaneStrip>);
    const btn = screen.getByRole('button', { name: /Devices/ });
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(btn.textContent).toBe('7');
    fireEvent.click(screen.getByTestId('extra'));
    expect(onExpand).not.toHaveBeenCalled();
    fireEvent.click(btn);
    expect(onExpand).toHaveBeenCalledTimes(1);
  });

  it('names the strip button with the title and count apart and points at the region', () => {
    render(<PaneStrip icon={<svg />} title="Devices" count={7} controls="pane" onExpand={vi.fn()} />);
    const btn = screen.getByRole('button', { name: 'Devices, 7' });
    expect(btn.getAttribute('aria-controls')).toBe('pane');
  });

  function Harness({ startCollapsed }: { startCollapsed: boolean }) {
    const [collapsed, setCollapsed] = useState(startCollapsed);
    const focus = usePaneToggleFocus();
    return collapsed
      ? <PaneStrip icon={<svg />} title="Devices" buttonRef={focus.claim} onExpand={() => { focus.request(); setCollapsed(false); }} />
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
