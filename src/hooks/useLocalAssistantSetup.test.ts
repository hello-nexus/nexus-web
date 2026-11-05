import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useLocalAssistantSetup } from './useLocalAssistantSetup';
import { fetchAssistantStatus, type AiAssistantStatus } from '../api/aiIntegration';

vi.mock('../api/aiIntegration', () => ({ fetchAssistantStatus: vi.fn() }));
vi.mock('./useMultiplexSocket', () => ({ useTopic: () => null }));

const make = (activeModel: string): AiAssistantStatus => ({
  runtimeState: 'running', downloadProgress: null, installedModels: [], activeModel, catalog: [], gpuMemoryGb: null, busy: null,
});

beforeEach(() => { vi.clearAllMocks(); });

describe('useLocalAssistantSetup', () => {
  it('drops a status fetched before a mutation applied a newer one', async () => {
    let resolveStale: (s: AiAssistantStatus) => void = () => {};
    vi.mocked(fetchAssistantStatus).mockImplementationOnce(() => new Promise<AiAssistantStatus>((r) => { resolveStale = r; }));
    const { result } = renderHook(() => useLocalAssistantSetup(true));

    act(() => { result.current.apply(make('fresh')); });
    await act(async () => { resolveStale(make('stale')); });

    expect(result.current.assistant?.activeModel).toBe('fresh');
  });
});
