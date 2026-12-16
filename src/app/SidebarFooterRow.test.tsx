import { cleanup, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
vi.mock('../lib/i18n', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
import { SidebarFooterRow } from './SidebarFooterRow';

const row = (over: Partial<React.ComponentProps<typeof SidebarFooterRow>> = {}) =>
  render(<SidebarFooterRow icon={<i />} label="Wingman" ariaLabel="Wingman, 3" compact={false} onClick={vi.fn()} {...over} />);

describe('SidebarFooterRow', () => {
  it('shows a spinner only when busy, on the right when expanded and on the icon when compact', () => {
    const view = row();
    expect(screen.getByRole('button').querySelector('svg')).toBeNull();
    view.unmount();
    row({ busy: true });
    expect(screen.getByRole('button').querySelector('svg')).not.toBeNull();
    cleanup();
    row({ busy: true, compact: true });
    expect(screen.getByRole('button').querySelector('svg')).not.toBeNull();
  });

  it('hides the badge at zero and caps a large count', () => {
    const view = row({ badge: 0 });
    expect(screen.getByRole('button')).toHaveTextContent(/^Wingman$/);
    view.unmount();
    row({ badge: 120 });
    expect(screen.getByRole('button')).toHaveTextContent('99+');
  });

  it('marks the active row as the current page and is a keyboard-reachable button without a title attribute', () => {
    row({ active: true });
    const button = screen.getByRole('button');
    expect(button).toHaveAttribute('aria-current', 'page');
    expect(button).not.toHaveAttribute('title');
    expect(button.tabIndex).toBe(0);
  });

  it('reuses the nav row classes, and a count becomes a status dot on the compact rail', () => {
    const view = row({ badge: 3 });
    expect(screen.getByRole('button')).toHaveTextContent('3');
    expect(screen.getByRole('button').className).toMatch(/item/);
    view.unmount();
    row({ badge: 3, compact: true });
    expect(screen.getByRole('button')).not.toHaveTextContent('3');
    expect(screen.getByRole('button').querySelector('[class*="statusIndicator"]')).not.toBeNull();
  });
});
