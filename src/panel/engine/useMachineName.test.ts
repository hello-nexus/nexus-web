import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const pingService = vi.fn();
const fetchPanelServiceInfo = vi.fn();
const setPanelHostName = vi.fn();

vi.mock('../../api/service', () => ({
  pingService: (...args: unknown[]) => pingService(...args),
}));

vi.mock('../../api/panel', () => ({
  fetchPanelServiceInfo: (...args: unknown[]) => fetchPanelServiceInfo(...args),
  setPanelHostName: (...args: unknown[]) => setPanelHostName(...args),
}));

import { useMachineName } from './useMachineName';

describe('useMachineName', () => {
  beforeEach(() => {
    pingService.mockReset();
    fetchPanelServiceInfo.mockReset();
    setPanelHostName.mockReset();
  });

  it('uses machineName directly when /ping returns it (loopback)', async () => {
    pingService.mockResolvedValue({ service: 'nexus-service', initialized: true, machineName: 'Desk-PC' });

    const { result } = renderHook(() => useMachineName(true, 'phone', undefined));

    await waitFor(() => expect(result.current.machineName).toBe('Desk-PC'));
    expect(fetchPanelServiceInfo).not.toHaveBeenCalled();
  });

  it('falls back to authenticated /panel/phone/service-info when non-loopback /ping omits machineName', async () => {
    pingService.mockResolvedValue({ service: 'nexus-service', initialized: true, platform: 'windows' });
    fetchPanelServiceInfo.mockResolvedValue({ machineName: 'LivingRoom-PC' });

    const { result } = renderHook(() => useMachineName(true, 'phone', undefined));

    await waitFor(() => expect(result.current.machineName).toBe('LivingRoom-PC'));
    expect(fetchPanelServiceInfo).toHaveBeenCalledTimes(1);
  });

  it('does not call fetchPanelServiceInfo when /ping fails (service offline)', async () => {
    pingService.mockResolvedValue(null);

    renderHook(() => useMachineName(true, 'phone', undefined));

    await waitFor(() => expect(pingService).toHaveBeenCalledTimes(1));
    expect(fetchPanelServiceInfo).not.toHaveBeenCalled();
  });
});
