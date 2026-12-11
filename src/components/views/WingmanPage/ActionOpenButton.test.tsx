import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ActionOpenButton } from './ActionOpenButton';
import { actionDestination } from './actionHistory';
import { CommandPaletteCtx, type PaletteController } from '../../../search/CommandPaletteContext';
import { takeCoolingFan } from '../../../lib/coolingFanIntent';
import type { WingmanAction } from '../../../api/wingman';

vi.mock('../../../lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const goView = vi.fn();
const controller = { isOpen: false, open: vi.fn(), close: vi.fn(), toggle: vi.fn(), host: { goView } } as unknown as PaletteController;
const act = (tool: string, args: Record<string, unknown> = {}): WingmanAction => ({ tool, args, ok: true, ts: '2026-12-11T00:00:00Z' } as WingmanAction);

beforeEach(() => { vi.clearAllMocks(); takeCoolingFan(); });

describe('actionDestination', () => {
  it('maps each change to the page it shows on, framing a single fan curve on its fan', () => {
    expect(actionDestination(act('set_brightness'))).toEqual({ open: 'lighting' });
    expect(actionDestination(act('apply_profile'))).toEqual({ open: 'profiles' });
    expect(actionDestination(act('set_fan_curve', { outputs: ['fan-2'] }))).toEqual({ open: 'cooling', with: { fan: 'fan-2' } });
    expect(actionDestination(act('set_fan_curve', { outputs: ['a', 'b'] }))).toEqual({ open: 'cooling' });
    expect(actionDestination(act('get_sensors'))).toBeNull();
  });
});

describe('ActionOpenButton', () => {
  it('opens the cooling page with the fan selected', () => {
    render(<CommandPaletteCtx.Provider value={controller}><ActionOpenButton action={act('set_fan_curve', { outputs: ['fan-2'] })} /></CommandPaletteCtx.Provider>);

    fireEvent.click(screen.getByRole('button', { name: 'wingman.history.open' }));
    expect(goView).toHaveBeenCalledWith('cooling', null);
    expect(takeCoolingFan()).toBe('fan-2');
  });

  it('renders nothing without a destination', () => {
    render(<CommandPaletteCtx.Provider value={controller}><ActionOpenButton action={act('get_sensors')} /></CommandPaletteCtx.Provider>);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
