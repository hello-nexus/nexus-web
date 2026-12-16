import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const build = vi.hoisted(() => ({ wingman: false }));
vi.mock('../lib/wingmanBuild', () => ({ get WINGMAN_BUILD() { return build.wingman; } }));

const lazy = vi.hoisted(() => ({ page: null as null | (() => JSX.Element) }));
vi.mock('../lib/wingmanLazy', () => ({ get WingmanPage() { return lazy.page; } }));
vi.mock('../components/views/Placeholder', () => ({
  Placeholder: ({ title }: { title: string }) => <div data-testid="placeholder">{title}</div>,
}));

import { WingmanRoute, wingmanTitleKey } from './WingmanRoute';

const PAGE_PROPS = { serviceOnline: true, connectionState: 'online' as const };

beforeEach(() => {
  build.wingman = false;
  lazy.page = null;
});

describe('the /system/wingman route in the public flavor', () => {
  it('falls back to the placeholder every unknown view gets, with no Wingman title', () => {
    render(<WingmanRoute view="wingman" {...PAGE_PROPS} />);
    expect(screen.getByTestId('placeholder').textContent).toBe('wingman');
    expect(wingmanTitleKey('wingman')).toBeNull();
  });

  it('gives the scan sub-route the same fallback', () => {
    render(<WingmanRoute view="wingman" tab="scan" {...PAGE_PROPS} />);
    expect(screen.getByTestId('placeholder')).toBeInTheDocument();
  });
});

describe('the /system/wingman route in a Wingman build', () => {
  beforeEach(() => {
    build.wingman = true;
    lazy.page = () => <div data-testid="wingman-page" />;
  });

  it('renders the page and titles the top bar Wingman', () => {
    render(<WingmanRoute view="wingman" {...PAGE_PROPS} />);
    expect(screen.getByTestId('wingman-page')).toBeInTheDocument();
    expect(screen.queryByTestId('placeholder')).toBeNull();
    expect(wingmanTitleKey('wingman')).toBe('wingman.title');
  });

  it('titles no other view', () => {
    expect(wingmanTitleKey('lighting')).toBeNull();
    expect(wingmanTitleKey(null)).toBeNull();
  });
});
