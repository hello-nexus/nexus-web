import { render, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LocalAssistantControls } from './LocalAssistantControls';
import { fetchAssistantStatus, type AiAssistantStatus } from '../../../api/aiIntegration';

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('../../../hooks/useMultiplexSocket', () => ({ useTopic: () => null }));
vi.mock('../../../api/aiIntegration', () => ({
  fetchAssistantStatus: vi.fn(),
  installRuntime: vi.fn(), removeRuntime: vi.fn(), setUseSystemOllama: vi.fn(),
  pullModel: vi.fn(), removeModel: vi.fn(), selectModel: vi.fn(),
}));

const status = (o: Partial<AiAssistantStatus>): AiAssistantStatus => ({
  runtimeState: 'running', systemOllamaDetected: false, useSystemOllama: false, downloadProgress: null,
  installedModels: [], activeModel: '', catalog: [{ id: 'm', label: 'M', downloadBytes: 1, ramHint: 'x', recommended: true }], busy: null, ...o,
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
});
