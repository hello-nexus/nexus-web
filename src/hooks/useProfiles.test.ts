import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useProfiles } from './useProfiles';
import { fetchProfiles } from '../api/profiles';
import { noteLibraryRefusal } from '../api/libraryNotice';

vi.mock('../api/profiles', () => ({
  fetchProfiles: vi.fn(),
  createProfile: vi.fn(),
  switchProfile: vi.fn(),
  renameProfile: vi.fn(),
  deleteProfile: vi.fn(),
  exportProfile: vi.fn(),
  importProfileFile: vi.fn(),
  fetchSharing: vi.fn(),
  setPrimaryProfile: vi.fn(),
  setCategoryShared: vi.fn(),
  resetProfile: vi.fn(),
  resetProfileCategory: vi.fn(),
}));

const ENTRY = { id: 'p1', name: 'Richmond', createdAt: '', updatedAt: '' };

beforeEach(() => {
  vi.clearAllMocks();
});

describe('useProfiles and a library that belongs to another account', () => {
  it('exposes the pending account and the account the answer was computed for', async () => {
    vi.mocked(fetchProfiles).mockResolvedValue({ profiles: [], activeId: '', libraryDecisionAccountId: 'acct-a', forAccountId: 'acct-a' });
    const { result } = renderHook(() => useProfiles(true));
    await waitFor(() => expect(result.current.libraryDecisionAccountId).toBe('acct-a'));
    expect(result.current.forAccountId).toBe('acct-a');
    expect(result.current.profiles).toEqual([]);
  });

  it('drops the pending marker once the service lists the library again', async () => {
    vi.mocked(fetchProfiles).mockResolvedValueOnce({ profiles: [], activeId: '', libraryDecisionAccountId: 'acct-a', forAccountId: 'acct-a' });
    const { result } = renderHook(() => useProfiles(true));
    await waitFor(() => expect(result.current.libraryDecisionAccountId).toBe('acct-a'));
    vi.mocked(fetchProfiles).mockResolvedValueOnce({ profiles: [ENTRY], activeId: 'p1', forAccountId: 'acct-a' });
    await result.current.refresh();
    await waitFor(() => expect(result.current.libraryDecisionAccountId).toBeNull());
    expect(result.current.profiles).toHaveLength(1);
  });

  it('keeps no list while disabled, so a later look cannot show a previous account\'s profiles', async () => {
    vi.mocked(fetchProfiles).mockResolvedValue({ profiles: [ENTRY], activeId: 'p1', forAccountId: null });
    const { result, rerender } = renderHook(({ on }) => useProfiles(on), { initialProps: { on: true } });
    await waitFor(() => expect(result.current.profiles).toHaveLength(1));
    rerender({ on: false });
    await waitFor(() => expect(result.current.profiles).toEqual([]));
    expect(result.current.activeId).toBe('');
  });
});

describe('useProfiles and a restore that is still running', () => {
  it('reads a missing flag as not pending', async () => {
    vi.mocked(fetchProfiles).mockResolvedValue({ profiles: [ENTRY], activeId: 'p1' });
    const { result } = renderHook(() => useProfiles(true));
    await waitFor(() => expect(result.current.profiles).toHaveLength(1));
    expect(result.current.libraryRestorePending).toBe(false);
  });

  it('refetches on a refused change, so the notice shows without a reload', async () => {
    vi.mocked(fetchProfiles).mockResolvedValueOnce({ profiles: [ENTRY], activeId: 'p1' });
    const { result } = renderHook(() => useProfiles(true));
    await waitFor(() => expect(result.current.profiles).toHaveLength(1));
    vi.mocked(fetchProfiles).mockResolvedValue({ profiles: [], activeId: '', libraryRestorePending: true });
    await act(async () => {
      await noteLibraryRefusal(new Response(JSON.stringify({ error: true, msg: 'library_restore_pending' }), { status: 409 }));
    });
    await waitFor(() => expect(result.current.libraryRestorePending).toBe(true));
  });

  it('polls while pending and stops once the list is back', async () => {
    vi.useFakeTimers();
    try {
      vi.mocked(fetchProfiles).mockResolvedValue({ profiles: [], activeId: '', libraryRestorePending: true });
      const { result } = renderHook(() => useProfiles(true));
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      expect(result.current.libraryRestorePending).toBe(true);
      vi.mocked(fetchProfiles).mockResolvedValue({ profiles: [ENTRY], activeId: 'p1', libraryRestorePending: false });
      await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
      expect(result.current.libraryRestorePending).toBe(false);
      expect(result.current.profiles).toHaveLength(1);
      const calls = vi.mocked(fetchProfiles).mock.calls.length;
      await act(async () => { await vi.advanceTimersByTimeAsync(20000); });
      expect(vi.mocked(fetchProfiles).mock.calls.length).toBe(calls);
    } finally {
      vi.useRealTimers();
    }
  });
});
