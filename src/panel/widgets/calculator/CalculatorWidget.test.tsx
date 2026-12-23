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

  it.each(['6x2', '8x2'] as const)('orders the keys as the mockup does at %s', size => {
    render(<CalculatorWidget widget={widget(size)} />);
    expect(labels()).toEqual([
      '√x', 'AC', '7', '8', '9', '÷',
      'x²', 'CE', '4', '5', '6', '×',
      '1/x', 'common.delete', '1', '2', '3', '−',
      '%', '±', '0', '.', '=', '+',
    ]);
  });

  it('shows the past calculation, the expression and the result, and keeps them when resized', () => {
    const { container, rerender } = render(<CalculatorWidget widget={widget('8x2')} />);
    const lines = () => [styles.history, styles.expression, styles.value].map(c => container.querySelector(`.${c}`)?.textContent);
    press('1', '2', '5', '0', '×', '1', '2', '=', '×', '8', '%', '=');
    expect(lines()).toEqual(['1,250 × 12 = 15,000', '15,000 × 8%', '1,200']);
    rerender(<CalculatorWidget widget={widget('4x6')} />);
    expect(lines()).toEqual(['1,250 × 12 = 15,000', '15,000 × 8%', '1,200']);
    rerender(<CalculatorWidget widget={widget('4x4')} />);
    expect(display(container)).toBe('1200');
  });
});
