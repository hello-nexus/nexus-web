import { render, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LocalAssistantControls } from './LocalAssistantControls';
import { fetchAssistantStatus, type AiAssistantStatus } from '../../../api/aiIntegration';

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) => (params ? `${key} ${Object.entries(params).map(([k, v]) => `${k}=${v}`).join(' ')}` : key),
  }),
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

  it('says persistently when no system Ollama was found and shows the adopted state when one was', async () => {
    vi.mocked(fetchAssistantStatus).mockResolvedValue(status({ useSystemOllama: true, systemOllamaState: 'notFound' }));
    const { findByText, rerender } = render(<LocalAssistantControls enabled serviceOnline />);
    expect(await findByText('settings.ai.assistant.runtime.useSystem.notFound')).toBeInTheDocument();

    vi.mocked(fetchAssistantStatus).mockResolvedValue(status({ useSystemOllama: true, systemOllamaState: 'adopted', systemOllamaDetected: true }));
    rerender(<LocalAssistantControls enabled={false} serviceOnline />);
    rerender(<LocalAssistantControls enabled serviceOnline />);
    expect(await findByText('settings.ai.assistant.runtime.useSystem.found')).toBeInTheDocument();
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
});
