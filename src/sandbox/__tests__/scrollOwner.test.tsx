// A vertical Scroll inside a wrapper of another vertical Scroll marks that wrapper, so the stylesheet leaves it free to shrink.
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { Scroll, Stack } from '../ui/components';

const owners = (container: HTMLElement) => container.querySelectorAll('[data-scroll-owner]');

describe('Scroll owner marking', () => {
  it('marks the wrapper between a nested vertical Scroll and the outer one', () => {
    const { container } = render(
      <Scroll direction="vertical"><Stack><Scroll direction="vertical">x</Scroll></Stack></Scroll>,
    );
    const wrapper = owners(container);
    expect(wrapper).toHaveLength(1);
    expect(wrapper[0].parentElement).toBe(container.firstElementChild);
  });

  it('marks nothing for a direct child scroll, a horizontal one, or a lone scroll', () => {
    expect(owners(render(<Scroll direction="vertical"><Scroll direction="vertical">x</Scroll></Scroll>).container)).toHaveLength(0);
    expect(owners(render(<Scroll direction="vertical"><Stack><Scroll direction="horizontal">x</Scroll></Stack></Scroll>).container)).toHaveLength(0);
    expect(owners(render(<Scroll direction="vertical">x</Scroll>).container)).toHaveLength(0);
  });

  it('removes the mark when the nested scroll goes away', () => {
    const view = render(<Scroll direction="vertical"><Stack><Scroll direction="vertical">x</Scroll></Stack></Scroll>);
    expect(owners(view.container)).toHaveLength(1);
    view.rerender(<Scroll direction="vertical"><Stack>y</Stack></Scroll>);
    expect(owners(view.container)).toHaveLength(0);
  });
});
