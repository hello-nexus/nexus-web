import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Anchor, Download, Lock, Plus, RotateCcw, Trash2, Upload } from 'lucide-react';
import { Badge } from '../../common/Badge/Badge';
import { Button } from '../../common/Button/Button';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { EditableText } from '../../common/Editable/EditableText';
import { ConfirmModal } from '../../common/ConfirmModal/ConfirmModal';
import { HoverTooltip } from '../../common/HoverTooltip/HoverTooltip';
import { PromptModal } from '../../common/PromptModal/PromptModal';
import { SortableList } from '../../common/SortableList/SortableList';
import { Select } from '../../common/Select/Select';
import { Notice } from '../../common/Notice/Notice';
import { setupSkipped } from '../../../api/pcSetup';
import {
  ACCOUNT_NOT_FOUND, ADMIN_REQUIRED, USER_ALREADY_ASSIGNED, exportProfile, fetchSessionAccounts, inspectProfileFile, wiringNoteKey,
  type AssignmentErrorBody, type DeviceKeysMode, type Preferences, type ProfileCategory, type ProfileFetchResult, type SessionAccount,
} from '../../../api/profiles';
import { useProfileSharing, type UseProfilesResult } from '../../../hooks/useProfiles';
import { isProfileNameTaken } from '../../../hooks/profileNameUtils';
import { useTranslation } from '../../../lib/i18n';
import { assignmentFor, assignmentsSupported, canManageAssignments, isLockedForSession, lockTooltipKey, NOBODY, sameUser } from './profileAssignmentUtils';
import { SharingSection } from './SharingSection';
import { ProfileRestoreModal } from './ProfileRestoreModal';
import { usePrivilegedImport } from '../../common/PrivilegedImportDialog/usePrivilegedImport';
import { presetImportErrorKey, type PrivilegedMode } from '../../../api/presetTransfer';
import type { ProfileResponse } from '../../../api/profiles';
import styles from './SettingsView.module.scss';

type ConfirmKind =
  | { kind: 'delete'; profileId: string; name: string }
  | { kind: 'resetProfile'; profileId: string; name: string }
  | { kind: 'resetCategory'; profileId: string; category: ProfileCategory; shared: boolean }
  | { kind: 'shareCategory'; category: ProfileCategory; primaryName: string }
  | { kind: 'replaceImport'; file: File; includeAppData: boolean; privileged: PrivilegedMode; deviceKeys: DeviceKeysMode }
  | { kind: 'moveAssignment'; profileId: string; targetName: string; userId: string; accountName: string; fromName: string };

export function ProfilesTab({ profiles, onPreferencesChanged }: { profiles: UseProfilesResult; onPreferencesChanged: (prefs: Preferences) => void }) {
  const { t } = useTranslation();
  const sharing = useProfileSharing(true);
  const privilegedImport = usePrivilegedImport();
  const [confirmTarget, setConfirmTarget] = useState<ConfirmKind | null>(null);
  const [deviceQuestion, setDeviceQuestion] = useState<{ answer: (mode: DeviceKeysMode | null) => void } | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [renameError, setRenameError] = useState<{ profileId: string; message: string } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [setupSkippedNote, setSetupSkippedNote] = useState(false);
  const [wiringNote, setWiringNote] = useState<ReturnType<typeof wiringNoteKey>>(null);
  const [pendingImport, setPendingImport] = useState<{ file: File; name: string; appIds: string[] } | null>(null);
  const [accounts, setAccounts] = useState<SessionAccount[]>([]);
  const [assignError, setAssignError] = useState<string | null>(null);
  const session = profiles.session ?? null;
  const assignments = useMemo(() => profiles.assignments ?? [], [profiles.assignments]);
  const supported = assignmentsSupported(session);
  const isAdmin = canManageAssignments(session);
  const fileRef = useRef<HTMLInputElement>(null);
  const switchingRef = useRef(false);
  // Per-profile attempt counter so a stale rename response (superseded by a
  // second rename on the same row before the first round-trip resolves)
  // can't redisplay a collision error over a state that already succeeded.
  const renameSeqRef = useRef<Record<string, number>>({});

  // Account list for the admin picker; a refetch per assignment change keeps
  // a newly created login visible without reopening Settings.
  const assignmentKey = assignments.map(a => `${a.profileId}:${a.userId}`).join(',');
  useEffect(() => {
    if (!isAdmin) { setAccounts([]); return; }
    let cancelled = false;
    void fetchSessionAccounts().then(r => { if (!cancelled && r.status === 200) setAccounts(r.accounts); });
    return () => { cancelled = true; };
  }, [isAdmin, assignmentKey]);

  const assignmentErrorText = useCallback((result: ProfileFetchResult<AssignmentErrorBody>) => {
    const code = result.body?.msg;
    if (code === ADMIN_REQUIRED) return t('settings.profiles.assign.errorAdmin');
    if (code === ACCOUNT_NOT_FOUND) return t('settings.profiles.assign.errorAccount');
    return t('settings.profiles.assign.errorGeneric');
  }, [t]);

  const handleAssign = async (profileId: string, userId: string) => {
    setAssignError(null);
    if (userId === NOBODY) {
      const result = await profiles.clearAssignment?.(profileId);
      if (result && (result.status < 200 || result.status >= 300)) setAssignError(assignmentErrorText(result));
      return;
    }
    const result = await profiles.setAssignment?.(profileId, userId);
    if (!result || (result.status >= 200 && result.status < 300)) return;
    if (result.status === 409 && result.body?.msg === USER_ALREADY_ASSIGNED && result.body.profileId) {
      const fromId = result.body.profileId;
      setConfirmTarget({
        kind: 'moveAssignment',
        profileId,
        targetName: profiles.profiles.find(p => p.id === profileId)?.name ?? '',
        userId,
        accountName: accounts.find(a => sameUser(a.userId, userId))?.displayName
          || assignments.find(a => sameUser(a.userId, userId))?.displayName
          || t('settings.profiles.assign.genericAccount'),
        fromName: profiles.profiles.find(p => p.id === fromId)?.name ?? '',
      });
      return;
    }
    setAssignError(assignmentErrorText(result));
  };

  const handleSwitch = (id: string) => {
    if (switchingRef.current) return;
    switchingRef.current = true;
    // Don't await - the active state flips once switchProfile's server
    // round-trip resolves, but the click handler doesn't need to block on it.
    profiles.switchProfile(id).then(ui => {
      switchingRef.current = false;
      if (ui) onPreferencesChanged(ui);
      // Primary badge follows whatever profile is active; refresh once the
      // switch has actually landed server-side.
      sharing.refresh();
    });
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setImportError(null);
    setSetupSkippedNote(false);
    setWiringNote(null);
    const info = await inspectProfileFile(file);
    if (info && info.appIds.length > 0) {
      setPendingImport({ file, name: info.name, appIds: info.appIds });
      return;
    }
    await runImport(file, true);
  };

  const showImported = useCallback((body: ProfileResponse | null) => {
    if (body?.msg === 'deck_action_requires_desktop') {
      setImportError(t(presetImportErrorKey('deck_action_requires_desktop')));
      return;
    }
    if (setupSkipped(body?.pcSetup)) setSetupSkippedNote(true);
    setWiringNote(wiringNoteKey(body?.wiring));
  }, [t]);

  const runImport = async (file: File, includeAppData: boolean) => {
    // The answers are kept for a replace that follows a name clash. The shared-keys question comes first: the
    // privileged one then covers only keys the import keeps.
    let answered: PrivilegedMode = 'drop';
    let deviceKeys: DeviceKeysMode | 'ask' = 'ask';
    const send = () => privilegedImport.run(mode => {
      if (mode !== 'ask') answered = mode;
      return profiles.importProfile(file, false, includeAppData, mode, deviceKeys);
    });
    let result = await send();
    if (result?.kind === 'deviceKeys') {
      const choice = await new Promise<DeviceKeysMode | null>(answer => setDeviceQuestion({ answer }));
      setDeviceQuestion(null);
      if (!choice) return;
      deviceKeys = choice;
      result = await send();
    }
    if (result?.kind !== 'done') return;
    if (result.body?.msg === 'profile_name_taken') {
      setConfirmTarget({ kind: 'replaceImport', file, includeAppData, privileged: answered, deviceKeys: deviceKeys === 'keep' ? 'keep' : 'drop' });
    } else {
      if (deviceKeys === 'keep') void sharing.refresh();
      showImported(result.body);
    }
  };

  const atLimit = profiles.profiles.length >= 5;

  const primaryId = sharing.config?.primaryProfileId ?? profiles.activeId;
  const sharedCats = useMemo(() => sharing.config?.sharedCategories ?? [], [sharing.config]);
  const counts = useMemo(() => sharing.config?.counts ?? {}, [sharing.config]);
  const onlyOneProfile = profiles.profiles.length <= 1;

  const handleConfirm = useCallback(async () => {
    if (!confirmTarget) return;
    const target = confirmTarget;
    setConfirmTarget(null);
    if (target.kind === 'delete') {
      await profiles.deleteProfile(target.profileId);
      await sharing.refresh();
    } else if (target.kind === 'resetProfile') {
      await sharing.resetProfile(target.profileId);
      await profiles.refresh();
    } else if (target.kind === 'resetCategory') {
      await sharing.resetCategory(target.profileId, target.category);
      await profiles.refresh();
    } else if (target.kind === 'shareCategory') {
      await sharing.setCategoryShared(target.category, true);
    } else if (target.kind === 'moveAssignment') {
      const result = await profiles.setAssignment?.(target.profileId, target.userId, true);
      if (result && (result.status < 200 || result.status >= 300)) setAssignError(assignmentErrorText(result));
    } else if (target.kind === 'replaceImport') {
      const result = await profiles.importProfile(target.file, true, target.includeAppData, target.privileged, target.deviceKeys);
      if (result.kind !== 'done') return;
      if (result.body?.msg === 'profile_name_taken') {
        setImportError(t('profile.importDuplicateName'));
      } else {
        if (target.deviceKeys === 'keep') void sharing.refresh();
        showImported(result.body);
      }
    }
  }, [confirmTarget, profiles, sharing, t, assignmentErrorText, showImported]);

  const confirmCopy = useMemo(() => {
    if (!confirmTarget) return null;
    if (confirmTarget.kind === 'delete') {
      return {
        title: t('profile.deleteConfirmTitle'),
        message: t('profile.deleteConfirm'),
        note: undefined,
        confirmLabel: t('profile.delete'),
        destructive: true,
      };
    }
    if (confirmTarget.kind === 'resetProfile') {
      const sharedNames = sharedCats.length > 0
        ? sharedCats.map(c => t(`settings.profiles.sharing.cat.${c}.label`)).join(', ')
        : '';
      return {
        title: t('settings.profiles.reset.profileTitle', { name: confirmTarget.name }),
        message: t('settings.profiles.reset.profileMessage', { name: confirmTarget.name }),
        note: sharedCats.length > 0
          ? t('settings.profiles.reset.sharedUntouched', { categories: sharedNames })
          : undefined,
        confirmLabel: t('settings.profiles.reset.action'),
        destructive: true,
      };
    }
    if (confirmTarget.kind === 'shareCategory') {
      const catLabel = t(`settings.profiles.sharing.cat.${confirmTarget.category}.label`);
      return {
        title: t('settings.profiles.sharing.shareConfirmTitle', { category: catLabel }),
        message: t('settings.profiles.sharing.shareConfirmMessage', {
          category: catLabel,
          primary: confirmTarget.primaryName,
        }),
        note: undefined,
        confirmLabel: t('settings.profiles.sharing.shareConfirmAction'),
        destructive: true,
      };
    }
    if (confirmTarget.kind === 'moveAssignment') {
      return {
        title: t('settings.profiles.assign.moveTitle'),
        message: t('settings.profiles.assign.moveMessage', {
          account: confirmTarget.accountName,
          from: confirmTarget.fromName,
          target: confirmTarget.targetName,
        }),
        note: undefined,
        confirmLabel: t('settings.profiles.assign.moveAction'),
        destructive: false,
      };
    }
    if (confirmTarget.kind === 'replaceImport') {
      return {
        title: t('profile.importReplaceTitle'),
        message: t('profile.importReplaceMessage'),
        note: undefined,
        confirmLabel: t('profile.importReplaceAction'),
        destructive: true,
      };
    }
    // resetCategory
    const catLabel = t(`settings.profiles.sharing.cat.${confirmTarget.category}.label`);
    return {
      title: t('settings.profiles.reset.categoryTitle', { category: catLabel }),
      message: confirmTarget.shared
        ? t('settings.profiles.reset.categorySharedMessage', { category: catLabel })
        : t('settings.profiles.reset.categoryPerProfileMessage', { category: catLabel }),
      confirmLabel: t('settings.profiles.reset.action'),
      destructive: true,
    };
  }, [confirmTarget, sharedCats, t]);

  return (
    <div className={styles.tabPanel}>
      <SettingsSection
        title={t('profile.tab.local')}
        description={t('settings.profiles.description')}
      >
      {profiles.profiles.length === 0 ? (
        <p className={styles.note} data-settings-aside="true">{t('settings.profiles.noProfiles')}</p>
      ) : (
        <SortableList
          className={styles.profileList}
          ariaLabel={t('settings.tab.profiles')}
          ids={profiles.profiles.map(p => p.id)}
          onReorder={ids => profiles.reorderProfiles(ids)}
          renderRow={(id, a) => {
            const p = profiles.profiles.find(x => x.id === id);
            if (!p) return null;
            const isActive = p.id === profiles.activeId;
            const isPrimary = p.id === primaryId;
            const assignment = assignmentFor(assignments, p.id);
            const locked = isLockedForSession(session, assignment);
            const assigneeName = assignment
              ? (assignment.accountAvailable ? assignment.displayName : t('settings.profiles.assign.unavailable', { name: assignment.displayName }))
              : '';
            const accountOptions = [
              { value: NOBODY, label: t('settings.profiles.assign.nobody') },
              ...accounts.map(a => ({ value: a.userId, label: a.displayName })),
              ...(assignment && !accounts.some(a => sameUser(a.userId, assignment.userId))
                ? [{ value: assignment.userId, label: assigneeName }]
                : []),
            ];
            return (
              <div
                ref={a.ref}
                role="listitem"
                style={a.style}
                {...a.attributes}
                {...a.listeners}
                className={`${styles.profileCard} ${isActive ? styles.profileCardActive : ''} ${locked ? styles.profileCardLocked : ''} ${a.isDragging ? a.placeholderClassName : ''}`}
                aria-disabled={locked || undefined}
                onClick={() => { if (!isActive && !locked) handleSwitch(p.id); }}
              >
                <div className={styles.profileInfo}>
                  {/* data-no-dnd: clicking the name edits it, never starts a drag. */}
                  <span data-no-dnd>
                    <EditableText
                      value={p.name}
                      onCommit={name => {
                        const trimmed = name.trim();
                        if (!trimmed || trimmed === p.name) {
                          if (renameError?.profileId === p.id) setRenameError(null);
                          return;
                        }
                        if (isProfileNameTaken(profiles.profiles, trimmed, p.id)) {
                          setRenameError({ profileId: p.id, message: t('profile.duplicateName') });
                          return;
                        }
                        setRenameError(null);
                        const seq = (renameSeqRef.current[p.id] ?? 0) + 1;
                        renameSeqRef.current[p.id] = seq;
                        profiles.renameProfile(p.id, trimmed).then(result => {
                          if (renameSeqRef.current[p.id] !== seq) return; // superseded by a later rename
                          if (result.body?.msg === 'profile_name_taken') {
                            setRenameError({ profileId: p.id, message: t('profile.duplicateName') });
                          }
                        });
                      }}
                      className={styles.profileName}
                      ariaLabel={t('profile.rename')}
                    />
                  </span>
                  {renameError?.profileId === p.id && (
                    <p
                      className={styles.profileRenameError}
                      role="alert"
                      aria-live="polite"
                    >
                      {renameError.message}
                    </p>
                  )}
                  {isActive && (
                    <Badge label={t('settings.profiles.active')} color="var(--accent)" />
                  )}
                </div>
                <div className={styles.profileActions} data-no-dnd onClick={(e) => e.stopPropagation()}>
                  {isAdmin ? (
                    <Select
                      value={accounts.find(a => assignment && sameUser(a.userId, assignment.userId))?.userId ?? assignment?.userId ?? NOBODY}
                      onChange={userId => { void handleAssign(p.id, userId); }}
                      options={accountOptions}
                      ariaLabel={t('settings.profiles.assign.label', { name: p.name })}
                    />
                  ) : supported && assignment ? (
                    <span className={styles.profileAssignee}>
                      {locked && (
                        <HoverTooltip body={t(lockTooltipKey(session), { name: assigneeName })} side="top">
                          <span role="img" tabIndex={0} aria-label={t('settings.profiles.assign.lockedLabel')} className={styles.profileLock}>
                            <Lock size={13} aria-hidden />
                          </span>
                        </HoverTooltip>
                      )}
                      {t('settings.profiles.assign.assignedTo', { name: assigneeName })}
                    </span>
                  ) : null}
                  {isPrimary ? (
                    <HoverTooltip body={t('settings.profiles.sharing.primaryBadgeTooltip')} side="top">
                      <span>
                        <Badge label={t('settings.profiles.sharing.primary')} color="var(--accent)" icon={<Anchor size={11} />} />
                      </span>
                    </HoverTooltip>
                  ) : (
                    <Button
                      type="button"
                      tone="ghost"
                      size="sm"
                      icon={<Anchor />}
                      onClick={() => sharing.setPrimary(p.id)}
                      title={t('settings.profiles.sharing.makePrimary')}
                      aria-label={t('settings.profiles.sharing.makePrimary')}
                    />
                  )}
                  <Button
                    type="button"
                    tone="ghost"
                    size="sm"
                    icon={<RotateCcw />}
                    onClick={() => setConfirmTarget({ kind: 'resetProfile', profileId: p.id, name: p.name })}
                    title={t('settings.profiles.reset.profile')}
                    aria-label={t('settings.profiles.reset.profile')}
                  />
                  <Button
                    type="button"
                    tone="ghost"
                    size="sm"
                    icon={<Upload />}
                    onClick={() => exportProfile(p.id, p.name)}
                    title={t('profile.export')}
                    aria-label={t('profile.export')}
                  />
                  {profiles.profiles.length > 1 && !isActive && (
                    <Button
                      type="button"
                      tone="danger"
                      size="sm"
                      icon={<Trash2 />}
                      onClick={() => setConfirmTarget({ kind: 'delete', profileId: p.id, name: p.name })}
                      title={isPrimary ? t('settings.profiles.sharing.deletePrimaryDisabled') : t('profile.delete')}
                      aria-label={isPrimary ? t('settings.profiles.sharing.deletePrimaryDisabled') : t('profile.delete')}
                      disabled={isPrimary}
                    />
                  )}
                </div>
              </div>
            );
          }}
        />
      )}

      <div className={styles.profileButtons} data-settings-aside="true">
        <Button
          type="button"
          tone="neutral"
          size="sm"
          icon={<Plus />}
          onClick={() => setCreateOpen(true)}
          disabled={atLimit}
        >
          {t('profile.create')}
        </Button>
        <Button
          type="button"
          tone="neutral"
          size="sm"
          icon={<Download />}
          onClick={() => fileRef.current?.click()}
          disabled={atLimit}
        >
          {t('profile.import')}
        </Button>
        <input ref={fileRef} type="file" accept=".nexusprofile,.json" style={{ display: 'none' }} onChange={handleImport} />
        {privilegedImport.dialog}
        <ConfirmModal
          open={deviceQuestion !== null}
          size="wide"
          title={t('profile.importDeviceKeysTitle')}
          message={t('profile.importDeviceKeysMessage')}
          destructive={false}
          disableEnter
          confirmLabel={t('profile.importDeviceKeysKeep')}
          onConfirm={() => deviceQuestion?.answer('keep')}
          primaryAction={{ label: t('profile.importDeviceKeysShared'), onSelect: () => deviceQuestion?.answer('drop') }}
          onCancel={() => deviceQuestion?.answer(null)}
        />
      </div>
      {atLimit && <p className={styles.note} data-settings-aside="true">{t('profile.maxReached')}</p>}
      {setupSkippedNote && <Notice tone="info" role="status">{t('profile.importSetupSkipped')}</Notice>}
      {wiringNote && <Notice tone="info" role="status">{t(wiringNote)}</Notice>}
      {assignError && <p className={styles.profileImportError} role="alert" data-settings-aside="true">{assignError}</p>}
      {importError && <p className={styles.profileImportError} role="alert" data-settings-aside="true">{importError}</p>}
      </SettingsSection>

      <PromptModal
        open={createOpen}
        title={t('profile.create')}
        message={t('profile.createPrompt')}
        maxLength={20}
        validate={raw => {
          const trimmed = raw.trim();
          if (!trimmed) return null;
          return isProfileNameTaken(profiles.profiles, trimmed) ? t('profile.duplicateName') : null;
        }}
        onConfirm={async raw => {
          const trimmed = raw.trim().slice(0, 20);
          if (!trimmed) return;
          const result = await profiles.createProfile(trimmed);
          if (result.body?.msg === 'profile_name_taken') {
            return t('profile.duplicateName');
          }
          setCreateOpen(false);
        }}
        onCancel={() => setCreateOpen(false)}
      />

      <SharingSection
        profiles={profiles}
        sharing={sharing}
        primaryId={primaryId}
        sharedCats={sharedCats}
        counts={counts}
        onlyOneProfile={onlyOneProfile}
        onResetCategory={(profileId, category, shared) =>
          setConfirmTarget({ kind: 'resetCategory', profileId, category, shared })
        }
        onShareCategory={(category) => {
          const primaryProfile = profiles.profiles.find(pp => pp.id === primaryId);
          setConfirmTarget({ kind: 'shareCategory', category, primaryName: primaryProfile?.name ?? '' });
        }}
      />

      {confirmTarget && confirmCopy && (
        <ConfirmModal
          open
          title={confirmCopy.title}
          message={confirmCopy.message}
          note={confirmCopy.note}
          confirmLabel={confirmCopy.confirmLabel}
          destructive={confirmCopy.destructive}
          onConfirm={handleConfirm}
          onCancel={() => setConfirmTarget(null)}
        />
      )}
      <ProfileRestoreModal
        open={pendingImport !== null}
        title={t('profile.restore.importTitle', { name: pendingImport?.name ?? '' })}
        confirmLabel={t('profile.restore.importAction')}
        appIds={pendingImport?.appIds ?? []}
        onConfirm={(includeAppData) => {
          const pending = pendingImport;
          setPendingImport(null);
          if (pending) void runImport(pending.file, includeAppData);
        }}
        onCancel={() => setPendingImport(null)}
      />
    </div>
  );
}
