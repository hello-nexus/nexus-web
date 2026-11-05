import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WingmanLocalModelEffort } from './WingmanLocalModelEffort';
import { selectActiveModel, type AiAssistantStatus } from '../../../api/aiIntegration';

vi.mock('../../../lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../../../api/aiIntegration', () => ({ selectActiveModel: vi.fn() }));

const assistant: AiAssistantStatus = {
  runtimeState: 'running', downloadProgress: null, activeModel: 'a', gpuMemoryGb: null, busy: null,
  installedModels: [{ id: 'a', sizeBytes: 1 }, { id: 'b', sizeBytes: 1 }],
  catalog: [
    { id: 'a', label: 'Alpha', downloadBytes: 1, ramHint: '', recommended: false, requiredGpuMemoryGb: 1, fitsGpu: true },
    { id: 'b', label: 'Beta', downloadBytes: 1, ramHint: '', recommended: false, requiredGpuMemoryGb: 1, fitsGpu: true },
  ],
};

beforeEach(() => { vi.clearAllMocks(); });

describe('WingmanLocalModelEffort', () => {
  it('lists installed models, selects the chosen one, and says effort belongs to Cloud', async () => {
    vi.mocked(selectActiveModel).mockResolvedValue({ kind: 'ok', status: { ...assistant, activeModel: 'b' } });
    const onStatus = vi.fn();
    const onEffort = vi.fn();
    render(<WingmanLocalModelEffort assistant={assistant} serviceOnline onStatus={onStatus} effort="medium" onEffort={onEffort} />);

    expect(screen.getByText('wingman.effort.localHint')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'wingman.effort.high' }));
    expect(onEffort).toHaveBeenCalledWith('high');
    fireEvent.click(screen.getByRole('button', { name: 'wingman.picker.model' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Beta' }));
    await waitFor(() => expect(selectActiveModel).toHaveBeenCalledWith('b'));
    await waitFor(() => expect(onStatus).toHaveBeenCalled());
  });
});
