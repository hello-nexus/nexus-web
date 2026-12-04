import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MonitorActivity } from './monitorActivityIcon';

describe('MonitorActivity icon', () => {
  it('renders a 24 viewBox svg with the screen, stand, base and pulse', () => {
    const { container } = render(<MonitorActivity />);
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('viewBox')).toBe('0 0 24 24');
    expect(svg?.querySelectorAll('path')).toHaveLength(3);
    expect(svg?.querySelectorAll('rect')).toHaveLength(1);
  });
});
