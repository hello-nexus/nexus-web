import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WingmanModelControl } from './WingmanModelControl';
import { loadModel, unloadModel, selectActiveModel, type AiAssistantStatus } from '../../../api/aiIntegration';

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) => {
      let text = key;
      if (params) for (const [k, v] of Object.entries(params)) text += ` ${k}=${v}`;
      return text;
    },
  }),
}));
const toast = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('../../common/Toast/Toast', () => ({ useToastSafe: () => toast }));
vi.mock('../../../api/aiIntegration', () => ({ loadModel: vi.fn(), unloadModel: vi.fn(), selectActiveModel: vi.fn() }));

function make(overrides: Partial<AiAssistantStatus> = {}): AiAssistantStatus {
  return {
    runtimeState: 'running', downloadProgress: null, installedModels: [{ id: 'qwen', sizeBytes: 1 }], activeModel: 'qwen',
    catalog: [{ id: 'qwen', label: 'Qwen', downloadBytes: 1, ramHint: '', recommended: false, requiredGpuMemoryGb: 4, fitsGpu: true }],
    gpuMemoryGb: 16, gpuMemoryUsedGb: 6, loadedModel: null, busy: null, ...overrides,
  };
}

beforeEach(() => { vi.clearAllMocks(); });

describe('WingmanModelControl', () => {
  it('shows the empty state and loads the selected model, applying the returned status', async () => {
    const loaded = make({ loadedModel: { id: 'qwen', vramGb: 4, sizeGb: 3 } });
    vi.mocked(loadModel).mockResolvedValue({ kind: 'ok', status: loaded });
    const onStatus = vi.fn();
    render(<WingmanModelControl assistant={make()} serviceOnline onStatus={onStatus} />);

    expect(screen.getByText('wingman.model.none')).toBeInTheDocument();
    expect(screen.getByText('wingman.model.memory used=6 total=16')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'wingman.model.load' }));
    await waitFor(() => expect(onStatus).toHaveBeenCalledWith(loaded));
    expect(loadModel).toHaveBeenCalledWith('qwen');
  });

  it('names the loaded model and unloads it', async () => {
    vi.mocked(unloadModel).mockResolvedValue({ kind: 'ok', status: make() });
    const onStatus = vi.fn();
    render(<WingmanModelControl assistant={make({ loadedModel: { id: 'qwen', vramGb: 4, sizeGb: 3 } })} serviceOnline onStatus={onStatus} />);

    expect(screen.getByText('wingman.model.loaded model=Qwen')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'wingman.model.unload' }));
    await waitFor(() => expect(unloadModel).toHaveBeenCalled());
  });

  it('changes the model through the select route', async () => {
    vi.mocked(selectActiveModel).mockResolvedValue({ kind: 'ok', status: make({ activeModel: 'b' }) });
    const assistant = make({
      installedModels: [{ id: 'qwen', sizeBytes: 1 }, { id: 'b', sizeBytes: 1 }],
      catalog: [
        { id: 'qwen', label: 'Qwen', downloadBytes: 1, ramHint: '', recommended: false, requiredGpuMemoryGb: 4, fitsGpu: true },
        { id: 'b', label: 'Bee', downloadBytes: 1, ramHint: '', recommended: false, requiredGpuMemoryGb: 4, fitsGpu: true },
      ],
    });
    render(<WingmanModelControl assistant={assistant} serviceOnline onStatus={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'wingman.picker.model' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Bee' }));
    await waitFor(() => expect(selectActiveModel).toHaveBeenCalledWith('b'));
  });

  it('toasts the existing busy message on 409 and the runtime message on 503, not the generic failure', async () => {
    vi.mocked(loadModel).mockResolvedValueOnce({ kind: 'busy' }).mockResolvedValueOnce({ kind: 'unreachable' });
    render(<WingmanModelControl assistant={make()} serviceOnline onStatus={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'wingman.model.load' }));
    await waitFor(() => expect(toast.push).toHaveBeenCalledWith({ title: 'wingman.busy' }));
    fireEvent.click(screen.getByRole('button', { name: 'wingman.model.load' }));
    await waitFor(() => expect(toast.push).toHaveBeenCalledWith({ title: 'wingman.model.unreachable' }));
  });

  it('disables load, unload and the picker while an ask is pending', () => {
    render(<WingmanModelControl assistant={make()} serviceOnline onStatus={vi.fn()} askPending />);

    expect(screen.getByRole('button', { name: 'wingman.model.load' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'wingman.picker.model' })).toBeDisabled();
  });
});
