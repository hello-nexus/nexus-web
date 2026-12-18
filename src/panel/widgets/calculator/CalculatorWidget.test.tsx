import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { PanelWidget, PanelWidgetSize } from '../../types';
import { CalculatorWidget } from './CalculatorWidget';
import styles from './CalculatorWidget.module.scss';

const widget = (size: PanelWidgetSize): PanelWidget => ({ id: 'calc', type: 'calculator', size, col: 0, row: 0 } as PanelWidget);

const labels = () => screen.getAllByRole('button').map(b => b.getAttribute('aria-label') ?? b.textContent);
const press = (...names: string[]) => names.forEach(name => fireEvent.click(screen.getByRole('button', { name })));
const display = (root: HTMLElement) => root.querySelector(`.${styles.displayText}`)?.textContent;

describe('CalculatorWidget sizes', () => {
  it('offers the same keys at 4x2 as at 4x4', () => {
    const { rerender } = render(<CalculatorWidget widget={widget('4x4')} />);
    const square = labels();
    rerender(<CalculatorWidget widget={widget('4x2')} />);
    const wide = labels();
    expect(square).toHaveLength(20);
    expect([...wide].sort()).toEqual([...square].sort());
  });

  it('calculates at 4x2 and keeps the value when resized', () => {
    const { container, rerender } = render(<CalculatorWidget widget={widget('4x2')} />);
    press('1', '2', '.', '5', '×', '4', '=');
    expect(display(container)).toBe('50');
    rerender(<CalculatorWidget widget={widget('4x4')} />);
    expect(display(container)).toBe('50');
    press('AC');
    expect(display(container)).toBe('0');
  });

  it('offers the same keys at 6x2, in the mockup\'s five-column order', () => {
    const { rerender } = render(<CalculatorWidget widget={widget('4x4')} />);
    const square = labels();
    rerender(<CalculatorWidget widget={widget('6x2')} />);
    expect(labels()).toEqual(['AC', '7', '8', '9', '÷', 'common.delete', '4', '5', '6', '×', '±', '1', '2', '3', '−', '%', '0', '.', '=', '+']);
    expect([...labels()].sort()).toEqual([...square].sort());
  });

  it('shows the last calculation and the one before it at 6x2', () => {
    const { container } = render(<CalculatorWidget widget={widget('6x2')} />);
    const tape = () => [styles.history, styles.expression, styles.displayText].map(c => container.querySelector(`.${c}`)?.textContent);
    press('5', '6', '+', '7', '2', '=');
    expect(tape()).toEqual(['', '56 + 72', '128']);
    press('×', '3');
    expect(tape()).toEqual(['56 + 72 = 128', '128 × 3', '3']);
    press('=');
    expect(tape()).toEqual(['56 + 72 = 128', '128 × 3', '384']);
    press('±');
    expect(tape()).toEqual(['128 × 3 = 384', '', '-384']);
    press('9');
    expect(tape()).toEqual(['128 × 3 = 384', '', '9']);
    press('AC');
    expect(tape()).toEqual(['', '', '0']);
  });
});
