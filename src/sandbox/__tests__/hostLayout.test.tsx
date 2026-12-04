import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { Frame, Grid, Scroll, Stack } from '../ui/components';

const box = (container: HTMLElement) => container.firstElementChild as HTMLElement;

// A flex child with min-height 0 is flexed below its content in a short tile and then spills over its
// neighbours, so only a grow container may collapse; the rest hold their content height.
describe('host layout containers keep their content height', () => {
  it.each([['Stack', Stack], ['Grid', Grid], ['Frame', Frame]] as const)('%s only collapses when it grows', (_name, Component) => {
    expect(box(render(<Component>x</Component>).container).style.minHeight).toBe('min-content');
    expect(box(render(<Component grow>x</Component>).container).style.minHeight).toBe('0px');
  });

  it('Scroll children are not flexed down along the scroll axis', () => {
    const el = box(render(<Scroll><span>a</span></Scroll>).container);
    // The rule lives in the module stylesheet; the class is what applies it.
    expect(el.className).toMatch(/scroll/);
  });
});
