import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../lib/i18n', () => ({
  useTranslation: () => ({ t: (k: string, p?: Record<string, string | number>) => (p ? `${k} ${JSON.stringify(p)}` : k) }),
}));

import { PairPhoneButton } from './PairPhoneButton';

const renderButton = (over: Partial<React.ComponentProps<typeof PairPhoneButton>> = {}) => {
  const onClick = vi.fn();
  render(<PairPhoneButton connectedCount={0} remoteEnabled disabled={false} compact={false} onClick={onClick} {...over} />);
  return onClick;
};

describe('PairPhoneButton', () => {
  it('is a quiet row with only the label when remote is on and nothing is connected', () => {
    renderButton();
    const row = screen.getByRole('button', { name: 'phonePair.title - phonePair.connectedDeviceOther {"count":0}' });
    expect(row).toHaveTextContent(/^phonePair\.title$/);
  });

  it('shows a green dot and the count only while phones are connected', () => {
    renderButton({ connectedCount: 2 });
    const row = screen.getByRole('button', { name: 'phonePair.title - phonePair.connectedDeviceOther {"count":2}' });
    expect(row).toHaveTextContent('phonePair.title2');
    expect(row.querySelector('[class*=dotInline]')).not.toBeNull();
  });

  it('shows the muted off label when remote is off, even if a count is passed', () => {
    renderButton({ remoteEnabled: false, connectedCount: 2 });
    const row = screen.getByRole('button', { name: 'phonePair.title - phonePair.killswitch.offLabel' });
    expect(row).toHaveTextContent('phonePair.killswitch.offLabel');
    expect(row.querySelector('[class*=dotInline]')).toBeNull();
  });

  it('opens on click and is disabled while the service is offline', () => {
    const onClick = renderButton();
    fireEvent.click(screen.getByRole('button'));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('is disabled when the service is offline', () => {
    renderButton({ disabled: true });
    expect(screen.getByRole('button')).toBeDisabled();
  });

  it('compact: icon only, the dot stays on the icon, and the label moves to the accessible name', () => {
    renderButton({ compact: true, connectedCount: 2 });
    const row = screen.getByRole('button', { name: /phonePair\.title/ });
    expect(row).not.toHaveTextContent('phonePair.title');
    expect(row.querySelector('[class*=statusIndicator]')).not.toBeNull();
    expect(row.querySelector('[class*=dotGood]')).not.toBeNull();
  });

  it('compact and idle: no dot', () => {
    renderButton({ compact: true });
    expect(screen.getByRole('button').querySelector('[class*=statusIndicator]')).toBeNull();
  });
});
