import { fireEvent, render, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LocalAssistantControls } from './LocalAssistantControls';
import { fetchAssistantStatus, pullModel, type AiAssistantStatus, type AssistantCatalogModel } from '../../../api/aiIntegration';

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) => (params ? `${key} ${Object.entries(params).map(([k, v]) => `${k}=${v}`).join(' ')}` : key),
  }),
}));
vi.mock('../../../hooks/useMultiplexSocket', () => ({ useTopic: () => null }));
vi.mock('../../../api/aiIntegration', () => ({
  fetchAssistantStatus: vi.fn(),
  installRuntime: vi.fn(), removeRuntime: vi.fn(),
  NEEDS_MORE_GPU_MEMORY: 'needs_more_gpu_memory',
  pullModel: vi.fn(), removeModel: vi.fn(), selectModel: vi.fn(),
}));

const status = (o: Partial<AiAssistantStatus>): AiAssistantStatus => ({
  runtimeState: 'running', downloadProgress: null,
  installedModels: [], activeModel: '', catalog: [{ id: 'm', label: 'M', downloadBytes: 1, ramHint: 'x', recommended: true, requiredGpuMemoryGb: 16, fitsGpu: true }], gpuMemoryGb: null, busy: null, ...o,
});

describe('LocalAssistantControls', () => {
  it('reports ready only when the runtime is up and an installed model is active', async () => {
    const onReadyChange = vi.fn();
    vi.mocked(fetchAssistantStatus).mockResolvedValue(status({ installedModels: [{ id: 'm', sizeBytes: 1 }], activeModel: 'm' }));
    render(<LocalAssistantControls enabled serviceOnline onReadyChange={onReadyChange} />);

    await waitFor(() => expect(onReadyChange).toHaveBeenLastCalledWith(true));
  });

  it('is not ready before a model is installed and fetches nothing while disabled', async () => {
    const onReadyChange = vi.fn();
    vi.mocked(fetchAssistantStatus).mockClear();
    vi.mocked(fetchAssistantStatus).mockResolvedValue(status({}));
    const { rerender } = render(<LocalAssistantControls enabled serviceOnline onReadyChange={onReadyChange} />);
    await waitFor(() => expect(fetchAssistantStatus).toHaveBeenCalled());
    expect(onReadyChange).not.toHaveBeenCalledWith(true);

    vi.mocked(fetchAssistantStatus).mockClear();
    rerender(<LocalAssistantControls enabled={false} serviceOnline onReadyChange={onReadyChange} />);
    expect(fetchAssistantStatus).not.toHaveBeenCalled();
  });

  it('shows the model download from the status pull field with a percent, and the pull error inline', async () => {
    vi.mocked(fetchAssistantStatus).mockResolvedValue(status({
      busy: { kind: 'pullingModel', model: 'm' },
      pull: { model: 'm', status: 'pulling', received: 42, total: 100 },
      pullError: 'disk full',
    }));
    const { findByText } = render(<LocalAssistantControls enabled serviceOnline />);

    expect(await findByText(/settings\.ai\.assistant\.progress\.downloading percent=42/)).toBeInTheDocument();
    expect(await findByText('settings.ai.assistant.pullError reason=disk full')).toBeInTheDocument();
  });

  it('shows a queued model behind the runtime install, and the runtime error inline', async () => {
    vi.mocked(fetchAssistantStatus).mockResolvedValue(status({
      runtimeState: 'downloading',
      busy: { kind: 'installingRuntime', model: 'm' },
      downloadProgress: { received: 10, total: 100 },
      lastError: 'network down',
    }));
    const { findByText, queryByRole } = render(<LocalAssistantControls enabled serviceOnline />);

    expect(await findByText('settings.ai.assistant.progress.queued')).toBeInTheDocument();
    expect(await findByText('settings.ai.assistant.error reason=network down')).toBeInTheDocument();
    expect(queryByRole('button', { name: /settings\.ai\.assistant\.model\.downloadAria/ })).not.toBeInTheDocument();
  });

  const catalog: AssistantCatalogModel[] = [
    { id: 'a', label: 'A', downloadBytes: 1, ramHint: 'x', recommended: false, requiredGpuMemoryGb: 16, fitsGpu: true },
    { id: 'b', label: 'B', downloadBytes: 1, ramHint: 'x', recommended: true, requiredGpuMemoryGb: 16, fitsGpu: true },
    { id: 'c', label: 'C', downloadBytes: 1, ramHint: 'x', recommended: false, requiredGpuMemoryGb: 32, fitsGpu: false },
  ];

  it('lists every catalog model, badges only the recommended one, and disables the ones that do not fit', async () => {
    vi.mocked(fetchAssistantStatus).mockResolvedValue(status({ catalog, gpuMemoryGb: 16 }));
    const { findByRole, getAllByText, getByText, getByRole } = render(<LocalAssistantControls enabled serviceOnline />);

    expect(await findByRole('button', { name: /downloadAria model=A/ })).toBeEnabled();
    expect(getByRole('button', { name: /downloadAria model=B/ })).toBeEnabled();
    expect(getByRole('button', { name: /downloadAria model=C/ })).toBeDisabled();
    expect(getAllByText('settings.ai.assistant.model.recommended')).toHaveLength(1);
    expect(getByText('settings.ai.assistant.model.needsGpu gb=32')).toBeInTheDocument();
  });

  it('shows no GPU warning and allows installs when GPU memory is unknown', async () => {
    const unknown = catalog.map(m => ({ ...m, fitsGpu: null }));
    vi.mocked(fetchAssistantStatus).mockResolvedValue(status({ catalog: unknown }));
    const { findByRole, getByRole, queryByText } = render(<LocalAssistantControls enabled serviceOnline />);

    expect(await findByRole('button', { name: /downloadAria model=A/ })).toBeEnabled();
    expect(getByRole('button', { name: /downloadAria model=C/ })).toBeEnabled();
    expect(queryByText(/needsGpu/)).not.toBeInTheDocument();
  });

  it('shows the needs-GPU message when the pull is refused with a 409', async () => {
    const unknown = catalog.map(m => ({ ...m, fitsGpu: null }));
    vi.mocked(fetchAssistantStatus).mockResolvedValue(status({ catalog: unknown }));
    vi.mocked(pullModel).mockResolvedValue('needs_more_gpu_memory');
    const { findByRole, findByText, getByRole } = render(<LocalAssistantControls enabled serviceOnline />);

    fireEvent.click(await findByRole('button', { name: /downloadAria model=C/ }));

    expect(await findByText('settings.ai.assistant.model.needsGpu gb=32')).toBeInTheDocument();
    expect(getByRole('button', { name: /downloadAria model=C/ })).toBeDisabled();
  });
  it('reports readiness once on the edge, not again when the callback identity changes', async () => {
    vi.mocked(fetchAssistantStatus).mockResolvedValue(status({ installedModels: [{ id: 'm', sizeBytes: 1 }], activeModel: 'm' }));
    const first = vi.fn();
    const { rerender } = render(<LocalAssistantControls enabled serviceOnline onReadyChange={first} />);
    await waitFor(() => expect(first).toHaveBeenCalledWith(true));

    const second = vi.fn();
    rerender(<LocalAssistantControls enabled serviceOnline onReadyChange={second} />);
    rerender(<LocalAssistantControls enabled serviceOnline onReadyChange={vi.fn()} />);
    expect(second).not.toHaveBeenCalled();
    expect(first.mock.calls.filter(([r]) => r === true)).toHaveLength(1);
  });

  it('shows the action error, without an unhandled rejection, when a pull request throws', async () => {
    vi.mocked(fetchAssistantStatus).mockResolvedValue(status({ catalog: catalog.map(m => ({ ...m, fitsGpu: null })) }));
    vi.mocked(pullModel).mockRejectedValue(new Error('network down'));
    const { findByRole, findByText } = render(<LocalAssistantControls enabled serviceOnline />);

    fireEvent.click(await findByRole('button', { name: /downloadAria model=C/ }));

    expect(await findByText('settings.ai.assistant.actionError')).toBeInTheDocument();
  });

  it('shows a busy refusal as an ordinary error with no needs-GPU state', async () => {
    const unknown = catalog.map(m => ({ ...m, fitsGpu: null }));
    vi.mocked(fetchAssistantStatus).mockResolvedValue(status({ catalog: unknown }));
    vi.mocked(pullModel).mockResolvedValue(null);
    const { findByRole, findByText, queryByText } = render(<LocalAssistantControls enabled serviceOnline />);

    fireEvent.click(await findByRole('button', { name: /downloadAria model=C/ }));

    expect(await findByText('settings.ai.assistant.actionError')).toBeInTheDocument();
    expect(queryByText(/needsGpu/)).not.toBeInTheDocument();
  });
});
