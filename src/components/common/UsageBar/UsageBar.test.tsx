import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { UsageBar } from './UsageBar';

describe('UsageBar', () => {
  it('never draws the part segment wider than the filled share', () => {
    const { container } = render(<UsageBar value={0.3} partValue={0.8} />);
    const widths = Array.from(container.querySelectorAll<HTMLElement>('[style]')).map((el) => el.style.width);
    expect(widths).toEqual(['30%', '30%']);
  });
});
