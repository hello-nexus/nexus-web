import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ColorSwatchPicker } from './ColorSwatchPicker';

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

describe('ColorSwatchPicker', () => {
  it('focuses the popover, not the hex field, on open so a touch keyboard stays down', async () => {
    render(<ColorSwatchPicker value="#ff8800" ariaLabel="Tint" onCommit={vi.fn()} />);
    fireEvent.click(screen.getByLabelText('Tint'));
    const popover = screen.getByRole('dialog', { name: 'Tint' });
    await act(async () => { await new Promise(r => requestAnimationFrame(() => r(null))); });
    const hex = popover.querySelector('input');
    expect(hex).not.toBeNull();
    expect(document.activeElement).not.toBe(hex);
    expect(popover.contains(document.activeElement)).toBe(true);
  });

  it('returns focus to the swatch on Escape from inside the popover', async () => {
    render(<ColorSwatchPicker value="#ff8800" ariaLabel="Tint" onCommit={vi.fn()} />);
    fireEvent.click(screen.getByLabelText('Tint'));
    await act(async () => { await new Promise(r => requestAnimationFrame(() => r(null))); });
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByLabelText('Tint'));
  });
});
