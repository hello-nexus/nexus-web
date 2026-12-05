import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { fetchProfiles, switchProfileDetailed } = vi.hoisted(() => ({
  fetchProfiles: vi.fn(),
  switchProfileDetailed: vi.fn(),
}));
vi.mock('../api/profiles', async importOriginal => ({
  ...(await importOriginal<typeof import('../api/profiles')>()),
  fetchProfiles,
  switchProfileDetailed,
}));

const { push, topicCallbacks } = vi.hoisted(() => ({ push: vi.fn(), topicCallbacks: new Map<string, () => void>() }));
vi.mock('../components/common/Toast/Toast', () => ({ useToastSafe: () => ({ push }) }));
vi.mock('./useMultiplexSocket', () => ({
  useTopicCallback: (topic: string, _enabled: boolean, cb: () => void) => { topicCallbacks.set(topic, cb); },
}));
vi.mock('../lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string>) => (params ? `${key} ${Object.values(params).join(',')}` : key),
  }),
}));

import { useProfiles } from './useProfiles';

const entry = (id: string) => ({ id, name: id, createdAt: '', updatedAt: '' });

describe('useProfiles per-account data', () => {
  beforeEach(() => {
    fetchProfiles.mockReset().mockResolvedValue({
      profiles: [entry('a'), entry('b')],
      activeId: 'a',
      assignments: [{ profileId: 'b', userId: 'S-1', displayName: 'Ann', accountAvailable: true }],
      session: { supported: true, userId: 'S-2', displayName: 'Bob', isAdmin: false, assignedProfileId: null },
    });
    switchProfileDetailed.mockReset();
    push.mockReset();
    topicCallbacks.clear();
  });

  it('exposes assignments and the session from GET /profiles', async () => {
    const { result } = renderHook(() => useProfiles(true));
    await waitFor(() => expect(result.current.session?.userId).toBe('S-2'));
    expect(result.current.assignments).toHaveLength(1);
  });

  it('tolerates an older service without the fields', async () => {
    fetchProfiles.mockResolvedValue({ profiles: [entry('a')], activeId: 'a' });
    const { result } = renderHook(() => useProfiles(true));
    await waitFor(() => expect(result.current.profiles).toHaveLength(1));
    expect(result.current.assignments).toEqual([]);
    expect(result.current.session).toBeNull();
  });

  it('toasts the owner on a 403 profile_assigned_to_other and keeps the active profile', async () => {
    switchProfileDetailed.mockResolvedValue({
      status: 403,
      body: { error: true, msg: 'profile_assigned_to_other', assignedTo: { userId: 'S-1', displayName: 'Ann' } },
    });
    const { result } = renderHook(() => useProfiles(true));
    await waitFor(() => expect(result.current.profiles).toHaveLength(2));

    let prefs: unknown = 'unset';
    await act(async () => { prefs = await result.current.switchProfile('b'); });

    expect(prefs).toBeNull();
    expect(push).toHaveBeenCalledWith({ title: 'settings.profiles.assign.switchDenied Ann' });
    expect(result.current.activeId).toBe('a');
  });

  it('uses the generic wording when the 403 names no owner', async () => {
    switchProfileDetailed.mockResolvedValue({ status: 403, body: { error: true, msg: 'profile_assigned_to_other' } });
    const { result } = renderHook(() => useProfiles(true));
    await waitFor(() => expect(result.current.profiles).toHaveLength(2));
    await act(async () => { await result.current.switchProfile('b'); });
    expect(push).toHaveBeenCalledWith({ title: 'settings.profiles.assign.switchDeniedGeneric' });
  });

  it('returns prefs and shows no toast on a successful switch', async () => {
    switchProfileDetailed.mockResolvedValueOnce({ status: 200, body: { switched: 'a', prefs: { theme: {} } } });
    const { result } = renderHook(() => useProfiles(true));
    await waitFor(() => expect(result.current.profiles).toHaveLength(2));
    let prefs: unknown = null;
    await act(async () => { prefs = await result.current.switchProfile('a'); });
    expect(prefs).toEqual({ theme: {} });
    expect(push).not.toHaveBeenCalled();
  });

  it('refetches GET /profiles when the prefs topic fires', async () => {
    const { result } = renderHook(() => useProfiles(true));
    await waitFor(() => expect(result.current.assignments).toHaveLength(1));
    fetchProfiles.mockResolvedValue({ profiles: [entry('a'), entry('b')], activeId: 'b', assignments: [] });

    await act(async () => { topicCallbacks.get('prefs')?.(); });

    await waitFor(() => expect(result.current.activeId).toBe('b'));
    expect(result.current.assignments).toEqual([]);
  });
});
