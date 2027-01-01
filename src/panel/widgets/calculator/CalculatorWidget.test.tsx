import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { PanelWidget, PanelWidgetSize } from '../../types';
import { PanelGlassSurfaceProvider } from '../common/PanelGlassSurfaceContext';
import { PanelPreviewProvider } from '../common/PanelPreviewContext';
import { CalculatorWidget } from './CalculatorWidget';
import styles from './CalculatorWidget.module.scss';

const copyWidgetText = vi.fn<(text: string, route: string) => Promise<boolean>>();
vi.mock('../../../lib/clipboard', () => ({ copyWidgetText: (text: string, route: string) => copyWidgetText(text, route) }));

const widget = (size: PanelWidgetSize): PanelWidget => ({ id: 'calc', type: 'calculator', size, col: 0, row: 0 } as PanelWidget);

const keys = () => screen.getAllByRole('button').filter(b => !b.classList.contains(styles.copyTarget));
const labels = () => keys().map(b => b.getAttribute('aria-label') ?? b.textContent);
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

describe('CalculatorWidget copy', () => {
  beforeEach(() => copyWidgetText.mockReset().mockResolvedValue(true));
  afterEach(() => {
    vi.useRealTimers();
    window.history.replaceState(null, '', '/');
  });

  const copyButton = () => screen.getByRole('button', { name: /^panel\.calculator\.copyValue/ });
  const tapCopy = async () => { await act(async () => { fireEvent.click(copyButton()); }); };

  it('copies the value without grouping and shows a tooltip that disappears', async () => {
    vi.useFakeTimers();
    render(<CalculatorWidget widget={widget('8x2')} />);
    press('1', '2', '5', '0', '×', '1', '2', '=');
    await tapCopy();
    expect(copyWidgetText).toHaveBeenCalledWith('15000', 'browser');
    expect(screen.getByRole('tooltip')).toHaveTextContent('panel.calculator.copied');
    act(() => { vi.advanceTimersByTime(1500); });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('copies the plain display at 4x4, and the keys still work after a copy', async () => {
    const { container } = render(<CalculatorWidget widget={widget('4x4')} />);
    press('7', '±');
    await tapCopy();
    expect(copyWidgetText).toHaveBeenCalledWith('-7', 'browser');
    press('AC', '3');
    expect(display(container)).toBe('3');
  });

  it('is a labeled button', () => {
    render(<CalculatorWidget widget={widget('4x4')} />);
    press('4', '2');
    expect(copyButton().tagName).toBe('BUTTON');
    expect(copyButton()).toHaveAttribute('aria-label', 'panel.calculator.copyValue');
  });

  it('copies nothing and shows no tooltip for an error', async () => {
    const { container } = render(<CalculatorWidget widget={widget('4x4')} />);
    press('1', '÷', '0', '=');
    const target = container.querySelector(`.${styles.copyTarget}`) as HTMLElement;
    expect(target).not.toHaveAttribute('aria-label');
    await act(async () => { fireEvent.click(target); });
    expect(copyWidgetText).not.toHaveBeenCalled();
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('shows no tooltip when the copy was refused', async () => {
    copyWidgetText.mockResolvedValue(false);
    render(<CalculatorWidget widget={widget('4x4')} />);
    await tapCopy();
    expect(copyWidgetText).toHaveBeenCalledWith('0', 'browser');
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it.each(['lcd-square', 'lcd-wide'] as const)('copies only to the PC clipboard on USB glass (%s)', async glass => {
    render(<PanelGlassSurfaceProvider value={glass}><CalculatorWidget widget={widget('4x4')} surface="monitor" /></PanelGlassSurfaceProvider>);
    await tapCopy();
    expect(copyWidgetText).toHaveBeenCalledWith('0', 'pc');
  });

  it('copies to the PC clipboard on the Y70, whose kiosk URL has no origin', async () => {
    window.history.replaceState(null, '', '/panel?surface=y70&token=x');
    render(<CalculatorWidget widget={widget('4x4')} surface="y70" />);
    await tapCopy();
    expect(copyWidgetText).toHaveBeenCalledWith('0', 'pcFirst');
  });

  it('copies to the PC clipboard in a promoted display kiosk', async () => {
    window.history.replaceState(null, '', '/panel/dev1?token=x&originX=0&originY=0');
    render(<CalculatorWidget widget={widget('4x4')} surface="monitor" />);
    await tapCopy();
    expect(copyWidgetText).toHaveBeenCalledWith('0', 'pcFirst');
  });

  it('uses the browser clipboard on a phone', async () => {
    render(<CalculatorWidget widget={widget('4x4')} surface="phone" />);
    await tapCopy();
    expect(copyWidgetText).toHaveBeenCalledWith('0', 'browser');
  });

  it('copies nothing in the add-widget preview', async () => {
    render(<PanelPreviewProvider value={true}><CalculatorWidget widget={widget('4x4')} /></PanelPreviewProvider>);
    await tapCopy();
    expect(copyWidgetText).not.toHaveBeenCalled();
  });
});
