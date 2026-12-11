import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { NexusProBadge } from './NexusProBadge';

const gradientIds = (svg: Element) => [...svg.querySelectorAll('linearGradient')].map(g => g.id);
const fills = (svg: Element) => [...svg.querySelectorAll('rect[fill^="url("]')].map(r => r.getAttribute('fill'));

describe('NexusProBadge', () => {
  it('is an image named PRO at the artwork aspect', () => {
    const { getByRole } = render(<NexusProBadge height={16} />);
    const svg = getByRole('img', { name: 'PRO' });
    expect(svg.getAttribute('viewBox')).toBe('0 0 146 72');
    expect(svg.getAttribute('height')).toBe('16');
    expect(svg.getAttribute('width')).toBe('32');
    expect(svg.querySelectorAll('path')).toHaveLength(1);
    expect(svg.querySelector('text, style, filter')).toBeNull();
  });

  it('leaves its size to CSS when no height is given', () => {
    const { getByRole } = render(<NexusProBadge className="inline" />);
    const svg = getByRole('img', { name: 'PRO' });
    expect(svg.hasAttribute('height')).toBe(false);
    expect(svg.hasAttribute('width')).toBe(false);
    expect(svg.getAttribute('class')).toBe('inline');
  });

  it('gives each copy on a page its own gradient ids, and paints from its own', () => {
    const { getAllByRole } = render(<><NexusProBadge height={16} /><NexusProBadge height={12} /><NexusProBadge /></>);
    const badges = getAllByRole('img', { name: 'PRO' });
    const ids = badges.flatMap(gradientIds);
    expect(ids).toHaveLength(6);
    expect(new Set(ids).size).toBe(6);
    for (const badge of badges) {
      expect(fills(badge)).toEqual(gradientIds(badge).map(id => `url(#${id})`));
    }
  });
});

describe('NexusProBadge hero size', () => {
  it('lg renders tall with the glow class, and an explicit height still wins', () => {
    const { getAllByRole } = render(<><NexusProBadge size="lg" /><NexusProBadge size="lg" height={30} /></>);
    const [big, sized] = getAllByRole('img', { name: 'PRO' });
    expect(big.getAttribute('height')).toBe('80');
    expect(big.getAttribute('class')).toMatch(/large/);
    expect(sized.getAttribute('class')).toMatch(/large/);
    expect(sized.getAttribute('height')).toBe('30');
  });
});
