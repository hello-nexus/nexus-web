import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmModal } from './ConfirmModal';

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

describe('ConfirmModal Enter handling', () => {
  const press = () => fireEvent.keyDown(document, { key: 'Enter' });

  it('confirms on Enter by default', () => {
    const onConfirm = vi.fn();
    render(<ConfirmModal open title="T" message="M" onConfirm={onConfirm} onCancel={() => {}} />);
    press();
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('does nothing on Enter when disableEnter is set, for confirm and primary action alike', () => {
    const onConfirm = vi.fn();
    const onSelect = vi.fn();
    render(<ConfirmModal open title="T" message="M" disableEnter primaryAction={{ label: 'P', onSelect }} onConfirm={onConfirm} onCancel={() => {}} />);
    press();
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
  });
});
