import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { DockSettings } from './DockSettings';

describe('DockSettings', () => {
  it('is off and says why while another widget is docked', () => {
    const onToggle = vi.fn();
    render(<DockSettings edge={null} taken onToggle={onToggle} onEdgeChange={() => {}} />);
    expect(screen.getByText('panel.dock.taken')).toBeTruthy();
    const toggle = screen.getByRole('switch');
    expect((toggle as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(toggle);
    expect(onToggle).not.toHaveBeenCalled();
  });

  it('offers the edge only for the docked widget', () => {
    const { rerender } = render(<DockSettings edge={null} taken={false} onToggle={() => {}} onEdgeChange={() => {}} />);
    expect(screen.queryByText('panel.editor.dock.position')).toBeNull();
    rerender(<DockSettings edge="bottom" taken={false} onToggle={() => {}} onEdgeChange={() => {}} />);
    expect(screen.getByText('panel.editor.dock.position')).toBeTruthy();
    expect(screen.getByText('panel.editor.dock.bottom')).toBeTruthy();
  });
});
