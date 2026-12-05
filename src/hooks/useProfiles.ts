import { useCallback, useEffect, useState } from 'react';
import { onLibraryRestorePending } from '../api/libraryNotice';
import {
  fetchProfiles, createProfile as apiCreate, switchProfile as apiSwitch,
  renameProfile as apiRename, deleteProfile as apiDelete,
  exportProfile as apiExport, importProfileFile as apiImport,
  fetchSharing, setPrimaryProfile as apiSetPrimary, setCategoryShared as apiSetCategoryShared,
  resetProfile as apiResetProfile, resetProfileCategory as apiResetProfileCategory,
  type ProfileEntry, type Preferences, type ProfileCategory, type SharingConfig,
  type ProfileFetchResult, type ProfileResponse,
} from '../api/profiles';

/** How often the list is re-read while the service reports the restore as still running. */
const RESTORE_POLL_MS = 5000;

const ORDER_KEY = 'nexus_profile_order';

function loadOrder(): string[] {
  try { return JSON.parse(localStorage.getItem(ORDER_KEY) || '[]'); }
  catch { return []; }
}

function saveOrder(ids: string[]) {
  localStorage.setItem(ORDER_KEY, JSON.stringify(ids));
}

function sortByOrder(profiles: ProfileEntry[], order: string[]): ProfileEntry[] {
  if (order.length === 0) return profiles;
  const indexMap = new Map(order.map((id, i) => [id, i]));
  return [...profiles].sort((a, b) => {
    const ai = indexMap.get(a.id) ?? Infinity;
    const bi = indexMap.get(b.id) ?? Infinity;
    return ai - bi;
  });
}

export interface UseProfilesResult {
  profiles: ProfileEntry[];
  activeId: string;
  /** Account that has to answer for a library belonging to another account; the service sends no profiles meanwhile. */
  libraryDecisionAccountId: string | null;
  /** The service hides the list, and refuses changes, until the previous account's profiles are restored. */
  libraryRestorePending: boolean;
  /** Account the current list was computed for; null when signed out or before the first answer. */
  forAccountId: string | null;
  switchProfile: (id: string) => Promise<Preferences | null>;
  createProfile: (name: string) => Promise<ProfileFetchResult<ProfileResponse>>;
  renameProfile: (id: string, name: string) => Promise<ProfileFetchResult<ProfileResponse>>;
  deleteProfile: (id: string) => Promise<void>;
  exportProfile: (id: string) => Promise<void>;
  importProfile: (file: File, replace?: boolean, includeAppData?: boolean) => Promise<ProfileFetchResult<ProfileResponse>>;
  reorderProfiles: (ids: string[]) => void;
  refresh: () => Promise<void>;
  loading: boolean;
}

export function useProfiles(enabled: boolean): UseProfilesResult {
  const [profiles, setProfiles] = useState<ProfileEntry[]>([]);
  const [activeId, setActiveId] = useState('');
  const [loading, setLoading] = useState(false);
  const [libraryDecisionAccountId, setLibraryDecisionAccountId] = useState<string | null>(null);
  const [libraryRestorePending, setLibraryRestorePending] = useState(false);
  const [forAccountId, setForAccountId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const data = await fetchProfiles();
    if (data) {
      const order = loadOrder();
      setProfiles(sortByOrder(data.profiles ?? [], order));
      setActiveId(data.activeId ?? '');
      setLibraryDecisionAccountId(data.libraryDecisionAccountId ?? null);
      setLibraryRestorePending(data.libraryRestorePending === true);
      setForAccountId(data.forAccountId ?? null);
    }
  }, []);

  // A refused change means the flag is already set; re-read so the notice shows.
  useEffect(() => (enabled ? onLibraryRestorePending(() => { void refresh(); }) : undefined), [enabled, refresh]);

  // Nothing signals the end of the restore, so poll only while it runs.
  useEffect(() => {
    if (!enabled || !libraryRestorePending) return undefined;
    const timer = setInterval(() => { void refresh(); }, RESTORE_POLL_MS);
    return () => clearInterval(timer);
  }, [enabled, libraryRestorePending, refresh]);

  useEffect(() => {
    if (!enabled) {
      // A list kept while nobody is looking could be another account's by the next look.
      setProfiles([]);
      setActiveId('');
      setLibraryRestorePending(false);
      return;
    }
    setLoading(true);
    refresh().finally(() => setLoading(false));
  }, [enabled, refresh]);

  const switchProfileFn = useCallback(async (id: string): Promise<Preferences | null> => {
    // activeId flips only once the server confirms the switch - consumers
    // (e.g. LightingPage) key profile-scoped fetches off activeId, and
    // flipping it before the server call resolves lets those fetches race
    // the switch and land on the still-active old profile.
    try {
      const resp = await apiSwitch(id);
      if (resp) {
        setActiveId(resp.switched && resp.switched !== id ? resp.switched : id);
        // Background refresh - manifest `updatedAt` etc. drive the settings
        // list ordering, not the switch UX.
        refresh().catch(() => { /* best-effort */ });
        return resp.prefs;
      }
    } catch {
      // resync profiles/activeId with the server in case of partial failure
    }
    refresh().catch(() => { /* best-effort */ });
    return null;
  }, [refresh]);

  const createProfileFn = useCallback(async (name: string) => {
    const result = await apiCreate(name);
    // A refused change is re-read too, so the list never shows what did not happen.
    await refresh();
    return result;
  }, [refresh]);

  const renameProfileFn = useCallback(async (id: string, name: string) => {
    const result = await apiRename(id, name);
    await refresh();
    return result;
  }, [refresh]);

  const deleteProfileFn = useCallback(async (id: string) => {
    await apiDelete(id);
    await refresh();
  }, [refresh]);

  const exportProfileFn = useCallback(async (id: string) => {
    const entry = profiles.find(p => p.id === id);
    await apiExport(id, entry?.name ?? 'profile');
  }, [profiles]);

  const importProfileFn = useCallback(async (file: File, replace = false, includeAppData = true) => {
    const result = await apiImport(file, replace, includeAppData);
    if (result.status >= 200 && result.status < 300) await refresh();
    return result;
  }, [refresh]);

  const reorderProfilesFn = useCallback((ids: string[]) => {
    saveOrder(ids);
    setProfiles(prev => sortByOrder(prev, ids));
  }, []);

  return {
    profiles, activeId, libraryDecisionAccountId, libraryRestorePending, forAccountId, switchProfile: switchProfileFn,
    createProfile: createProfileFn, renameProfile: renameProfileFn,
    deleteProfile: deleteProfileFn, exportProfile: exportProfileFn,
    importProfile: importProfileFn, reorderProfiles: reorderProfilesFn,
    refresh, loading,
  };
}

export interface UseProfileSharingResult {
  config: SharingConfig | null;
  loading: boolean;
  setPrimary: (profileId: string) => Promise<void>;
  setCategoryShared: (category: ProfileCategory, shared: boolean) => Promise<void>;
  resetProfile: (profileId: string) => Promise<void>;
  resetCategory: (profileId: string, category: ProfileCategory) => Promise<void>;
  refresh: () => Promise<void>;
}

export function useProfileSharing(enabled: boolean): UseProfileSharingResult {
  const [config, setConfig] = useState<SharingConfig | null>(null);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    const data = await fetchSharing();
    if (data) setConfig(data);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    setLoading(true);
    refresh().finally(() => setLoading(false));
  }, [enabled, refresh]);

  const setPrimary = useCallback(async (profileId: string) => {
    await apiSetPrimary(profileId);
    await refresh();
  }, [refresh]);

  const setCategorySharedFn = useCallback(async (category: ProfileCategory, shared: boolean) => {
    await apiSetCategoryShared(category, shared);
    await refresh();
  }, [refresh]);

  const resetProfileFn = useCallback(async (profileId: string) => {
    await apiResetProfile(profileId);
  }, []);

  const resetCategoryFn = useCallback(async (profileId: string, category: ProfileCategory) => {
    await apiResetProfileCategory(profileId, category);
  }, []);

  return {
    config, loading,
    setPrimary,
    setCategoryShared: setCategorySharedFn,
    resetProfile: resetProfileFn,
    resetCategory: resetCategoryFn,
    refresh,
  };
}
