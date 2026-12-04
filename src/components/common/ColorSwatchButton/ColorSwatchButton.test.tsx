import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ColorSwatchButton } from './ColorSwatchButton';

describe('ColorSwatchButton', () => {
  it('paints the color and reports the disclosure state', () => {
    const onClick = vi.fn();
    const { rerender } = render(<ColorSwatchButton color="#ff0000" ariaLabel="Accent" onClick={onClick} />);
    const btn = screen.getByLabelText('Accent');
    expect(btn).toHaveStyle({ backgroundColor: '#ff0000' });
    expect(btn).toHaveAttribute('aria-haspopup', 'dialog');
    expect(btn).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(btn);
    expect(onClick).toHaveBeenCalledTimes(1);
    rerender(<ColorSwatchButton color="#ff0000" ariaLabel="Accent" open onClick={onClick} />);
    expect(btn).toHaveAttribute('aria-expanded', 'true');
  });
});
