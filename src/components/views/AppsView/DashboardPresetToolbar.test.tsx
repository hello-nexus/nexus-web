import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { UseDashboardLayoutResult } from '../../../panel/engine/useDashboardLayout';

vi.mock('../../../api/dashboardPresets', () => ({
  fetchDashboardPresets: vi.fn().mockResolvedValue({ presets: [{ id: 'a', name: 'A' }], activeId: 'a' }),
  activateDashboardPreset: vi.fn(),
  createDashboardPreset: vi.fn().mockResolvedValue({ presets: [{ id: 'a', name: 'A' }], activeId: 'a' }),
  deleteDashboardPreset: vi.fn(),
  renameDashboardPreset: vi.fn(),
  importDashboardPreset: vi.fn(),
}));
vi.mock('../../../hooks/useMultiplexSocket', () => ({ useTopicCallback: () => {} }));
vi.mock('../../../lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../../../lib/platform', () => ({ isApplePlatform: () => false }));
vi.mock('../../common/Select/Select', () => ({ Select: () => <div /> }));

import { DashboardPresetToolbar } from './DashboardPresetToolbar';
import { importDashboardPreset } from '../../../api/dashboardPresets';

function state(over: Partial<UseDashboardLayoutResult>): UseDashboardLayoutResult {
  return {
    layout: {} as never, loaded: true, setLayout: vi.fn(), flush: vi.fn(), replaceFromService: vi.fn(),
    canUndo: false, canRedo: false, undo: vi.fn(), redo: vi.fn(), setLayoutQuiet: vi.fn(), resetHistory: vi.fn(), ...over,
  };
}

describe('DashboardPresetToolbar history', () => {
  it('offers Undo and Redo bound to the layout history', async () => {
    const layoutState = state({ canUndo: true, canRedo: false });
    render(<DashboardPresetToolbar layoutState={layoutState} />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'lighting.layoutPresets.undo' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'lighting.layoutPresets.undo' }));
    expect(layoutState.undo).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'lighting.layoutPresets.redo' })).toBeDisabled();
  });
});

describe('DashboardPresetToolbar import', () => {
  it('asks about privileged actions and resends with the answer', async () => {
    vi.mocked(importDashboardPreset)
      .mockResolvedValueOnce({ kind: 'privileged', kinds: ['hotkey'] })
      .mockResolvedValueOnce({ kind: 'ok', data: { presets: [], activeId: null } });
    const replaceFromService = vi.fn(<T,>(op: () => Promise<T>) => op());
    const { container } = render(<DashboardPresetToolbar layoutState={state({ replaceFromService, flush: vi.fn().mockResolvedValue(undefined) })} />);
    const file = new File(['x'], 'a.nexus-preset');
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [file] } });
    fireEvent.click(await screen.findByRole('button', { name: 'presets.transfer.privileged.withoutThem' }));
    await waitFor(() => expect(importDashboardPreset).toHaveBeenLastCalledWith(file, expect.anything(), 'drop'));
  });
});

describe('DashboardPresetToolbar import history', () => {
  const replacer = (reloaded: () => void) => vi.fn(async <T,>(op: () => Promise<T>, replaced?: (result: T) => boolean) => {
    const result = await op();
    if (!replaced || replaced(result)) reloaded();
    return result;
  });

  it('leaves the layout history alone when the question is cancelled', async () => {
    vi.mocked(importDashboardPreset).mockReset();
    vi.mocked(importDashboardPreset).mockResolvedValue({ kind: 'privileged', kinds: ['hotkey'] });
    const reloaded = vi.fn();
    const replaceFromService = replacer(reloaded);
    const { container } = render(<DashboardPresetToolbar layoutState={state({ replaceFromService, flush: vi.fn().mockResolvedValue(undefined) })} />);
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [new File(['x'], 'a.nexus-preset')] } });
    fireEvent.click(await screen.findByRole('button', { name: 'confirm.cancel' }));
    await waitFor(() => expect(screen.queryByRole('list')).toBeNull());
    expect(importDashboardPreset).toHaveBeenCalledTimes(1);
    expect(replaceFromService).toHaveBeenCalledTimes(1);
    expect(reloaded).not.toHaveBeenCalled();
  });

  it('refreshes the layout after an unasked import', async () => {
    vi.mocked(importDashboardPreset).mockReset();
    vi.mocked(importDashboardPreset).mockResolvedValue({ kind: 'ok', data: { presets: [], activeId: null } });
    const reloaded = vi.fn();
    const replaceFromService = replacer(reloaded);
    const { container } = render(<DashboardPresetToolbar layoutState={state({ replaceFromService, flush: vi.fn().mockResolvedValue(undefined) })} />);
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [new File(['x'], 'a.nexus-preset')] } });
    await waitFor(() => expect(reloaded).toHaveBeenCalledTimes(1));
    expect(replaceFromService).toHaveBeenCalledTimes(1);
  });
});
