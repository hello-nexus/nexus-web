import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useScrollTopOnChange } from './useScrollTopOnChange';

function Probe({ tab, other }: { tab: string; other?: number }) {
  const ref = useScrollTopOnChange<HTMLDivElement>(tab);
  return <div ref={ref} data-testid="scroller" data-other={other} />;
}

describe('useScrollTopOnChange', () => {
  it('resets scrollTop when the key changes', () => {
    const { rerender } = render(<Probe tab="a" />);
    screen.getByTestId('scroller').scrollTop = 300;
    rerender(<Probe tab="b" />);
    expect(screen.getByTestId('scroller').scrollTop).toBe(0);
  });

  it('keeps scrollTop on rerenders with the same key', () => {
    const { rerender } = render(<Probe tab="a" />);
    screen.getByTestId('scroller').scrollTop = 300;
    rerender(<Probe tab="a" other={1} />);
    expect(screen.getByTestId('scroller').scrollTop).toBe(300);
  });

  it('does not touch the initial scroll position', () => {
    const { rerender } = render(<Probe tab="a" />);
    rerender(<Probe tab="a" />);
    expect(screen.getByTestId('scroller').scrollTop).toBe(0);
  });
});
