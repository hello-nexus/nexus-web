import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FanStripIndicators } from './FanStripIndicators';
import type { FanChannel } from '../../../../api/cooling';

const ch = (id: string, name: string, dutyPercent: number): FanChannel => ({ id, name, dutyPercent, rpm: 0, mode: 'Auto' });

describe('FanStripIndicators', () => {
  it('fills each indicator by its duty and names it with the percent', () => {
    const { container } = render(<FanStripIndicators selectedIds={new Set()} onSelect={() => {}} label="Fans" channels={[ch('a', 'Front', 40), ch('b', 'Rear', 100)]} />);
    expect(screen.getByRole('list', { name: 'Fans' })).toBeTruthy();
    expect(screen.getByLabelText('Front (40%)')).toBeTruthy();
    expect(screen.getByLabelText('Rear (100%)')).toBeTruthy();
    const levels = Array.from(container.querySelectorAll('[data-level]')).map(e => e.getAttribute('data-level'));
    expect(levels).toEqual(['0.4', '1']);
  });

  it('renders a channel without a reading empty and names it without a percent', () => {
    const { container } = render(<FanStripIndicators selectedIds={new Set()} onSelect={() => {}} label="Fans" channels={[ch('a', 'Pump', Number.NaN)]} />);
    expect(screen.getByLabelText('Pump')).toBeTruthy();
    expect(container.querySelector('[data-level]')?.getAttribute('data-level')).toBe('0');
  });

  it('reports the pressed channel and marks the selected one', () => {
    const onSelect = vi.fn();
    render(<FanStripIndicators label="Fans" selectedIds={new Set(['b'])} onSelect={onSelect} channels={[ch('a', 'Front', 40), ch('b', 'Rear', 100)]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Front (40%)' }));
    expect(onSelect).toHaveBeenCalledWith('a');
    expect(screen.getByRole('button', { name: 'Rear (100%)' }).getAttribute('aria-pressed')).toBe('true');
  });
});
