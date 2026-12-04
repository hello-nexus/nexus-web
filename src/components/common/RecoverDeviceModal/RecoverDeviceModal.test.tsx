import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { RecoverDeviceModal } from './RecoverDeviceModal';

vi.mock('../../../lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const CANDIDATES = [
  { firmwareType: 'np50', name: 'HYTE NP50', version: '2.0.5.1' },
  { firmwareType: 'smarthub', name: 'HYTE SmartHub', version: '1.0.2' },
];

describe('RecoverDeviceModal', () => {
  it('keeps Recover disabled until the checkbox is ticked, then confirms the first candidate', () => {
    const onConfirm = vi.fn();
    render(<RecoverDeviceModal candidates={CANDIDATES} onConfirm={onConfirm} onCancel={vi.fn()} />);

    const recover = screen.getByRole('button', { name: 'devices.firmware.recovery.action' }) as HTMLButtonElement;
    expect(recover.disabled).toBe(true);
    fireEvent.click(recover);
    expect(onConfirm).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('checkbox'));
    expect(recover.disabled).toBe(false);
    fireEvent.click(recover);
    expect(onConfirm).toHaveBeenCalledWith(CANDIDATES[0]);
  });

  it('lists plain device names with the first preselected', () => {
    render(<RecoverDeviceModal candidates={CANDIDATES} onConfirm={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByText('HYTE NP50')).toBeTruthy();
    expect(screen.queryByText(/most likely/i)).toBeNull();
  });

  it('disables Cancel and ignores it while busy', () => {
    const onCancel = vi.fn();
    render(<RecoverDeviceModal candidates={CANDIDATES} busy onConfirm={vi.fn()} onCancel={onCancel} />);
    const cancel = screen.getByRole('button', { name: 'confirm.cancel' }) as HTMLButtonElement;
    expect(cancel.disabled).toBe(true);
    fireEvent.click(cancel);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('ignores Escape and a backdrop click while busy, and honors them when idle', () => {
    const onCancel = vi.fn();
    const { rerender } = render(<RecoverDeviceModal candidates={CANDIDATES} busy onConfirm={vi.fn()} onCancel={onCancel} />);
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(screen.getByRole('alertdialog'));
    expect(onCancel).not.toHaveBeenCalled();

    rerender(<RecoverDeviceModal candidates={CANDIDATES} onConfirm={vi.fn()} onCancel={onCancel} />);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('shows a refusal message and disables Recover while busy', () => {
    render(<RecoverDeviceModal candidates={CANDIDATES} busy error="Another flash is running" onConfirm={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByText('Another flash is running')).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox'));
    expect((screen.getByRole('button', { name: 'devices.firmware.recovery.action' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
