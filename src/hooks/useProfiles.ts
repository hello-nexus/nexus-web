import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from '../lib/i18n';
import { useToastSafe } from '../components/common/Toast/Toast';
import { useTopicCallback } from './useMultiplexSocket';
import {
  fetchProfiles, createProfile as apiCreate, switchProfileDetailed as apiSwitch,
  setProfileAssignment as apiSetAssignment, clearProfileAssignment as apiClearAssignment,
  PROFILE_ASSIGNED_TO_OTHER, type ProfileAssignment, type SessionUser, type AssignmentErrorBody,
  renameProfile as apiRename, deleteProfile as apiDelete,
  exportProfile as apiExport, importProfileFile as apiImport,
  fetchSharing, setPrimaryProfile as apiSetPrimary, setCategoryShared as apiSetCategoryShared,
  resetProfile as apiResetProfile, resetProfileCategory as apiResetProfileCategory,
  type ProfileEntry, type Preferences, type ProfileCategory, type SharingConfig,
  type ProfileFetchResult, type ProfileResponse,
} from '../api/profiles';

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
  switchProfile: (id: string) => Promise<Preferences | null>;
  createProfile: (name: string) => Promise<ProfileFetchResult<ProfileResponse>>;
  renameProfile: (id: string, name: string) => Promise<ProfileFetchResult<ProfileResponse>>;
  deleteProfile: (id: string) => Promise<void>;
  exportProfile: (id: string) => Promise<void>;
  importProfile: (file: File, replace?: boolean, includeAppData?: boolean) => Promise<ProfileFetchResult<ProfileResponse>>;
  reorderProfiles: (ids: string[]) => void;
  /** Absent in test doubles and from a service without per-account profiles. */
  assignments?: ProfileAssignment[];
  session?: SessionUser | null;
  setAssignment?: (profileId: string, userId: string, move?: boolean) => Promise<ProfileFetchResult<AssignmentErrorBody>>;
  clearAssignment?: (profileId: string) => Promise<ProfileFetchResult<AssignmentErrorBody>>;
  refresh: () => Promise<void>;
  loading: boolean;
}

export function useProfiles(enabled: boolean): UseProfilesResult {
  const [profiles, setProfiles] = useState<ProfileEntry[]>([]);
  const [activeId, setActiveId] = useState('');
  const [loading, setLoading] = useState(false);
  const [assignments, setAssignments] = useState<ProfileAssignment[]>([]);
  const [session, setSession] = useState<SessionUser | null>(null);
  const { t } = useTranslation();
  const { push } = useToastSafe();

  const refresh = useCallback(async () => {
    const data = await fetchProfiles();
    if (data) {
      setAssignments(data.assignments ?? []);
      setSession(data.session ?? null);
      const order = loadOrder();
      setProfiles(sortByOrder(data.profiles ?? [], order));
      setActiveId(data.activeId ?? '');
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    setLoading(true);
    refresh().finally(() => setLoading(false));
  }, [enabled, refresh]);

  // Assignment edits, follower switches and console-user changes all broadcast on prefs; refetch the canonical list.
  useTopicCallback('prefs', enabled, () => { refresh().catch(() => { /* best-effort */ }); });

  const switchProfileFn = useCallback(async (id: string): Promise<Preferences | null> => {
    // activeId flips only once the server confirms the switch - consumers
    // (e.g. LightingPage) key profile-scoped fetches off activeId, and
    // flipping it before the server call resolves lets those fetches race
    // the switch and land on the still-active old profile.
    try {
      const { status, body } = await apiSwitch(id);
      if (status === 403 && body?.msg === PROFILE_ASSIGNED_TO_OTHER) {
        // One toast from the hook, so every surface that switches (top bar, search, Settings) reports a denial the same way.
        const owner = body.assignedTo?.displayName;
        push({ title: owner ? t('settings.profiles.assign.switchDenied', { name: owner }) : t('settings.profiles.assign.switchDeniedGeneric') });
        refresh().catch(() => { /* best-effort */ });
      } else if (status >= 200 && status < 300 && body?.prefs) {
        setActiveId(body.switched && body.switched !== id ? body.switched : id);
        // Background refresh - manifest `updatedAt` etc. drive the settings
        // list ordering, not the switch UX.
        refresh().catch(() => { /* best-effort */ });
        return body.prefs;
      }
    } catch {
      // resync profiles/activeId with the server in case of partial failure
    }
    refresh().catch(() => { /* best-effort */ });
    return null;
  }, [refresh, push, t]);

  const setAssignmentFn = useCallback(async (profileId: string, userId: string, move = false) => {
    const result = await apiSetAssignment(profileId, userId, move);
    if (result.status >= 200 && result.status < 300) await refresh();
    return result;
  }, [refresh]);

  const clearAssignmentFn = useCallback(async (profileId: string) => {
    const result = await apiClearAssignment(profileId);
    if (result.status >= 200 && result.status < 300) await refresh();
    return result;
  }, [refresh]);

  const createProfileFn = useCallback(async (name: string) => {
    const result = await apiCreate(name);
    if (result.status >= 200 && result.status < 300) await refresh();
    return result;
  }, [refresh]);

  const renameProfileFn = useCallback(async (id: string, name: string) => {
    const result = await apiRename(id, name);
    if (result.status >= 200 && result.status < 300) await refresh();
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
    profiles, activeId, switchProfile: switchProfileFn,
    createProfile: createProfileFn, renameProfile: renameProfileFn,
    deleteProfile: deleteProfileFn, exportProfile: exportProfileFn,
    importProfile: importProfileFn, reorderProfiles: reorderProfilesFn,
    assignments, session,
    setAssignment: setAssignmentFn, clearAssignment: clearAssignmentFn,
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
