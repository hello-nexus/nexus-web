import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WingmanOptions } from './WingmanOptions';
import { CommandPaletteCtx, type PaletteController } from '../../../search/CommandPaletteContext';
import { fireSearchSignal } from '../../../search/signals';

vi.mock('../../../lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../../../search/signals', () => ({ fireSearchSignal: vi.fn() }));

const goView = vi.fn();
const controller = { isOpen: false, open: vi.fn(), close: vi.fn(), toggle: vi.fn(), host: { goView } } as unknown as PaletteController;

const renderOptions = (options: Parameters<typeof WingmanOptions>[0]['options'], onPick = vi.fn()) =>
  render(
    <CommandPaletteCtx.Provider value={controller}>
      <WingmanOptions options={options} onPick={onPick} />
    </CommandPaletteCtx.Provider>,
  );

beforeEach(() => { vi.clearAllMocks(); });

describe('WingmanOptions', () => {
  it('sends a prompt option and navigates for an open option', () => {
    const onPick = vi.fn();
    renderOptions([{ label: 'Dim it', prompt: 'dim' }, { label: 'Open Wingman settings', open: 'settings.wingman' }], onPick);

    fireEvent.click(screen.getByRole('button', { name: 'Dim it' }));
    expect(onPick).toHaveBeenCalledWith('dim');
    fireEvent.click(screen.getByRole('button', { name: 'Open Wingman settings' }));
    expect(goView).toHaveBeenCalledWith('settings', 'wingman');
  });

  it('opens the Lighting page and then the Studio for lighting.studio', () => {
    renderOptions([{ label: 'Open lighting studio', open: 'lighting.studio' }]);

    fireEvent.click(screen.getByRole('button', { name: 'Open lighting studio' }));
    expect(goView).toHaveBeenCalledWith('lighting', null);
    expect(fireSearchSignal).toHaveBeenCalledWith('open-studio');
  });

  it('opens the Frames page for frames', () => {
    renderOptions([{ label: 'Open frames', open: 'frames' }]);

    fireEvent.click(screen.getByRole('button', { name: 'Open frames' }));
    expect(goView).toHaveBeenCalledWith('frames', null);
  });

  it('renders no button for an unknown destination id', () => {
    renderOptions([{ label: 'Open games', open: 'games' }, { label: 'Open nowhere', open: 'nowhere' }]);

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('WingmanOptions with params', () => {
  it('opens Monitoring on the metric tab with the staged window and app', async () => {
    const { takeMonitoringApp, takeMonitoringRange } = await import('../../../panel/widgets/monitoring/monitoringRangeNav');
    renderOptions([{ label: 'Unity CPU', open: 'monitoring', with: { metric: 'cpu', range: '7d', app: 'Unity' } }]);

    fireEvent.click(screen.getByRole('button', { name: 'Unity CPU' }));
    expect(goView).toHaveBeenCalledWith('monitoring', 'cpu');
    const range = takeMonitoringRange();
    expect(range && range.to - range.from).toBe(7 * 86_400_000);
    expect(takeMonitoringApp()).toBe('Unity');
  });

  it('still opens the page when the params are junk', () => {
    renderOptions([{ label: 'Open settings', open: 'settings', with: { section: 'zzz' } }]);

    fireEvent.click(screen.getByRole('button', { name: 'Open settings' }));
    expect(goView).toHaveBeenCalledWith('settings', null);
  });
});
