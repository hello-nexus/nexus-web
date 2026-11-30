import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { UseDashboardLayoutResult } from '../../../panel/engine/useDashboardLayout';

vi.mock('../../../api/dashboardPresets', () => ({
  fetchDashboardPresets: vi.fn().mockResolvedValue({ presets: [{ id: 'a', name: 'A' }], activeId: 'a' }),
  activateDashboardPreset: vi.fn(),
  createDashboardPreset: vi.fn().mockResolvedValue({ presets: [{ id: 'a', name: 'A' }], activeId: 'a' }),
  deleteDashboardPreset: vi.fn(),
  renameDashboardPreset: vi.fn(),
}));
vi.mock('../../../hooks/useMultiplexSocket', () => ({ useTopicCallback: () => {} }));
vi.mock('../../../lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../../../lib/platform', () => ({ isApplePlatform: () => false }));
vi.mock('../../common/Select/Select', () => ({ Select: () => <div /> }));

import { DashboardPresetToolbar } from './DashboardPresetToolbar';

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
