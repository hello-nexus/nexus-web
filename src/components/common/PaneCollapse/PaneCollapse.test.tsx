import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PaneStrip, PaneTitleButton } from './PaneCollapse';

describe('PaneCollapse', () => {
  it('collapses from the expanded title button', () => {
    const onCollapse = vi.fn();
    render(<PaneTitleButton title="Devices" onCollapse={onCollapse} />);
    const btn = screen.getByRole('button', { name: 'Devices' });
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(btn);
    expect(onCollapse).toHaveBeenCalledTimes(1);
  });

  it('expands from the strip, shows the count, and keeps its children out of the toggle', () => {
    const onExpand = vi.fn();
    render(<PaneStrip title="Devices" count={7} onExpand={onExpand}><div data-testid="extra" /></PaneStrip>);
    const btn = screen.getByRole('button', { name: /Devices/ });
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(btn.textContent).toContain('7');
    fireEvent.click(screen.getByTestId('extra'));
    expect(onExpand).not.toHaveBeenCalled();
    fireEvent.click(btn);
    expect(onExpand).toHaveBeenCalledTimes(1);
  });
});
