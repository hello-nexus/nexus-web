import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CloudProfilesSection } from './CloudProfilesSection';
import type { UseCloudAccountsResult } from '../../../hooks/useCloudAccounts';
import type { UseSyncStatusResult } from '../../../hooks/useSyncStatus';
import type { UseProfilesResult } from '../../../hooks/useProfiles';
import { deleteCloudProfile, fetchCloudLibrary, importCloudProfile } from '../../../api/cloud';

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({
    language: 'en',
    t: (key: string, params?: Record<string, string | number>) => {
      let text = key;
      if (params) for (const [k, v] of Object.entries(params)) text += ` ${k}=${v}`;
      return text;
    },
  }),
}));

const accountsResult = vi.fn<() => UseCloudAccountsResult>();
const syncResult = vi.fn<() => UseSyncStatusResult>();

vi.mock('../../../hooks/useCloudAccounts', () => ({
  useCloudAccounts: () => accountsResult(),
}));
vi.mock('../../../hooks/useSyncStatus', () => ({
  useSyncStatus: () => syncResult(),
}));
vi.mock('../../../api/cloud', () => ({
  fetchCloudLibrary: vi.fn(),
  importCloudProfile: vi.fn(),
  deleteCloudProfile: vi.fn(),
  resolveLibraryDecision: vi.fn(),
}));
vi.mock('./Account/AccountSignInModal', () => ({
  AccountSignInModal: ({ open, onSignedIn }: { open: boolean; onSignedIn: () => void }) => (
    open ? <button type="button" onClick={onSignedIn}>mock-sign-in-modal</button> : null
  ),
}));

const SIGNED_OUT: UseCloudAccountsResult = { activeAccountId: null, activeAccount: null, loaded: true, refresh: vi.fn() };
const SIGNED_IN: UseCloudAccountsResult = {
  activeAccountId: 'acct-1',
  loaded: true,
  activeAccount: { accountId: 'acct-1', email: 'a@example.com', username: 'alpha', avatar: null, isPrivate: false, emailVerified: true },
  refresh: vi.fn(),
};

const BASE_SYNC: UseSyncStatusResult = {
  state: 'idle',
  lastSyncAt: null,
  conflicts: [],
  profiles: [],
  libraryDecisionAccountId: null,
  syncNow: vi.fn().mockResolvedValue({ ok: true }),
  resolve: vi.fn(),
  refresh: vi.fn(),
};

function makeProfiles(overrides: Partial<UseProfilesResult> = {}): UseProfilesResult {
  return {
    profiles: [{ id: 'p1', name: 'Main', createdAt: '', updatedAt: '' }],
    activeId: 'p1',
    libraryDecisionAccountId: null,
    libraryRestorePending: false,
    forAccountId: null,
    switchProfile: vi.fn().mockResolvedValue(null),
    createProfile: vi.fn().mockResolvedValue({ status: 200, body: null }),
    renameProfile: vi.fn().mockResolvedValue({ status: 200, body: null }),
    deleteProfile: vi.fn().mockResolvedValue(undefined),
    exportProfile: vi.fn().mockResolvedValue(undefined),
    importProfile: vi.fn().mockResolvedValue({ status: 200, body: null }),
    reorderProfiles: vi.fn(),
    refresh: vi.fn().mockResolvedValue(undefined),
    loading: false,
    ...overrides,
  };
}

const PROFILES = makeProfiles();

function renderSection() {
  return render(<CloudProfilesSection profiles={PROFILES} />);
}

const LIBRARY = {
  machines: [
    {
      installId: 'this-one', hostname: 'T1', isThisMachine: true, lastSeenAt: 't',
      profiles: [{ profileId: 'p1', name: 'Default', revision: 1, sizeBytes: 10, updatedAt: 't' }],
    },
    {
      installId: 'other', hostname: 'HYTEY70', isThisMachine: false, lastSeenAt: 't',
      profiles: [{ profileId: 'p2', name: 'Default', revision: 1, sizeBytes: 10, updatedAt: 't' }],
    },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  accountsResult.mockReturnValue(SIGNED_IN);
  syncResult.mockReturnValue(BASE_SYNC);
  vi.mocked(fetchCloudLibrary).mockResolvedValue(LIBRARY);
  vi.mocked(importCloudProfile).mockResolvedValue({ status: 200, body: { error: false } });
  vi.mocked(deleteCloudProfile).mockResolvedValue({ error: false });
});

describe('CloudProfilesSection signed-out state', () => {
  it('prompts to sign in instead of showing backup controls', () => {
    accountsResult.mockReturnValue(SIGNED_OUT);
    renderSection();

    expect(screen.getByText('profile.cloud.signedOut.title')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'profile.cloud.backup.syncNow' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'profile.cloud.import.open' })).not.toBeInTheDocument();
    // The prompt stands alone: no section title describing a list that cannot
    // exist while signed out.
    expect(screen.queryByText('profile.cloud.title')).not.toBeInTheDocument();
  });

  it('opens the sign-in dialog in place and re-reads the account once signed in', () => {
    accountsResult.mockReturnValue(SIGNED_OUT);
    renderSection();

    expect(screen.queryByText('mock-sign-in-modal')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'profile.cloud.signedOut.signIn' }));
    fireEvent.click(screen.getByText('mock-sign-in-modal'));

    expect(SIGNED_OUT.refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('mock-sign-in-modal')).not.toBeInTheDocument();
  });
});

describe('CloudProfilesSection backup control', () => {
  function syncNowButton() {
    return screen.getByRole('button', { name: 'profile.cloud.backup.syncNow' });
  }

  it('backs up only the clicked profile and leaves the other rows clickable', async () => {
    const pending = new Map<string, () => void>();
    const syncNow = vi.fn((profileId?: string) => new Promise<{ ok: boolean }>(res => { pending.set(profileId!, () => res({ ok: false })); }));
    syncResult.mockReturnValue({ ...BASE_SYNC, syncNow });
    const twoProfiles = {
      ...PROFILES,
      profiles: [...PROFILES.profiles, { id: 'p2', name: 'Second', createdAt: '', updatedAt: '' }],
    } as unknown as UseProfilesResult;
    render(<CloudProfilesSection profiles={twoProfiles} />);
    const buttons = () => screen.getAllByRole('button', { name: 'profile.cloud.backup.syncNow' });
    await waitFor(() => expect(buttons()).toHaveLength(2));

    fireEvent.click(buttons()[1]);
    expect(syncNow).toHaveBeenLastCalledWith('p2');
    expect(buttons()[1]).toHaveAttribute('data-loading', 'true');
    expect(buttons()[0]).not.toHaveAttribute('data-loading');
    expect(buttons()[0]).not.toBeDisabled();

    fireEvent.click(buttons()[0]);
    expect(syncNow).toHaveBeenLastCalledWith('p1');
    expect(buttons()[0]).toHaveAttribute('data-loading', 'true');

    await act(async () => { pending.get('p2')?.(); await Promise.resolve(); });
    await waitFor(() => expect(buttons()[1]).not.toHaveAttribute('data-loading'));
    expect(buttons()[0]).toHaveAttribute('data-loading', 'true');
  });

  it('regression: a status poll landing before the click resolves does not clear the spinner', async () => {
    let resolveSync: (() => void) | undefined;
    const syncNow = vi.fn().mockReturnValue(new Promise<void>(res => { resolveSync = () => res(); }));
    syncResult.mockReturnValue({ ...BASE_SYNC, syncNow });
    const { rerender } = renderSection();
    await waitFor(() => expect(syncNowButton()).toBeInTheDocument());

    fireEvent.click(syncNowButton());

    // A background poll re-renders with an already-idle status that predates
    // the click; the spinner must survive it.
    syncResult.mockReturnValue({ ...BASE_SYNC, state: 'idle', syncNow });
    rerender(<CloudProfilesSection profiles={PROFILES} />);
    await act(async () => { await Promise.resolve(); });
    expect(syncNowButton()).toHaveAttribute('data-loading', 'true');

    await act(async () => { resolveSync?.(); await Promise.resolve(); });
    await waitFor(() => {
      expect(syncNowButton()).not.toHaveAttribute('data-loading', 'true');
    });
  });
});

describe('CloudProfilesSection profile list', () => {
  it('names the owning computer on other-computer rows', async () => {
    renderSection();

    // The other-computers row is named by its machine. This computer's row is
    // labelled from the LOCAL profile ("Main"), which is the name that is true
    // here even if the backup was taken under a different one.
    await waitFor(() => expect(screen.getByText('HYTEY70')).toBeInTheDocument());
    expect(screen.getAllByText('Default')).toHaveLength(1);
    expect(screen.getByText('Main')).toBeInTheDocument();
  });

  it('stamps other-computer rows with when they were backed up', async () => {
    vi.mocked(fetchCloudLibrary).mockResolvedValue({
      machines: [LIBRARY.machines[0], {
        ...LIBRARY.machines[1],
        profiles: [{ ...LIBRARY.machines[1].profiles[0], updatedAt: '2026-08-28T02:31:10.000Z' }],
      }],
    });
    renderSection();

    await waitFor(() => expect(screen.getByText('HYTEY70')).toBeInTheDocument());
    expect(screen.getByText(/^profile\.cloud\.backup\.lastSynced/)).toBeInTheDocument();
  });

  it('chips every row with its computer, this one included', async () => {
    renderSection();

    await waitFor(() => expect(screen.getByText('HYTEY70')).toBeInTheDocument());
    expect(screen.getByText('T1')).toBeInTheDocument();
  });

  it('reports an import failure beside the import buttons, not under this computer', async () => {
    // A 409 body used to be discarded by postService, so the conflict showed
    // as a generic failure - and it rendered in the wrong section.
    vi.mocked(importCloudProfile).mockResolvedValue({ status: 400, body: { error: true, msg: 'nope' } });
    renderSection();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'profile.cloud.import.open' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'profile.cloud.import.open' }));

    const alert = await screen.findByRole('alert');
    const othersHeading = screen.getByText('profile.cloud.others.title');
    // The alert must sit inside the other-computers section.
    expect(othersHeading.closest('section')).toContainElement(alert);
  });

  it('separates this computer from the others and stamps its own backup time', async () => {
    syncResult.mockReturnValue({
      ...BASE_SYNC,
      profiles: [{ profileId: 'p1', name: 'Default', lastSyncedAt: '2026-08-28T02:31:10.000Z', revision: 1 }],
    });
    renderSection();

    await waitFor(() => expect(screen.getByText('profile.cloud.others.title')).toBeInTheDocument());
    expect(screen.getByText(/profile\.cloud\.backup\.lastSynced/)).toBeInTheDocument();
    expect(screen.getByText('HYTEY70')).toBeInTheDocument();
  });

  it('hides the other-computers section when nothing else has backed up', async () => {
    vi.mocked(fetchCloudLibrary).mockResolvedValue({ machines: [LIBRARY.machines[0]] });
    renderSection();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'profile.cloud.backup.syncNow' })).toBeInTheDocument();
    });
    expect(screen.queryByText('profile.cloud.others.title')).not.toBeInTheDocument();
  });

  it('offers import only on another computer profile and copies it in one click', async () => {
    renderSection();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'profile.cloud.import.open' })).toBeInTheDocument();
    });
    // One button, for the row that is not this machine.
    expect(screen.getAllByRole('button', { name: 'profile.cloud.import.open' })).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'profile.cloud.import.open' }));

    await waitFor(() => {
      expect(importCloudProfile).toHaveBeenCalledWith('other', 'p2', false, true);
    });
  });

  it('shows an info notice, not an error, when the import skipped the PC setup', async () => {
    vi.mocked(importCloudProfile).mockResolvedValue({ status: 200, body: { error: false, pcSetup: 'skipped_other_machine' } });
    renderSection();

    fireEvent.click(await screen.findByRole('button', { name: 'profile.cloud.import.open' }));

    const note = await screen.findByText('profile.importSetupSkipped');
    expect(note.closest('[data-tone]')).toHaveAttribute('data-tone', 'info');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('marks the row as imported once the copy lands', async () => {
    renderSection();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'profile.cloud.import.open' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'profile.cloud.import.open' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'profile.cloud.import.done' })).toBeInTheDocument();
    });
  });

  it('asks whether to replace on a name clash and retries with replaceExisting', async () => {
    vi.mocked(importCloudProfile).mockResolvedValueOnce({ status: 409, body: { error: true, msg: 'profile_name_taken' } });
    renderSection();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'profile.cloud.import.open' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'profile.cloud.import.open' }));

    await waitFor(() => {
      expect(screen.getByText('profile.cloud.import.nameTaken.title')).toBeInTheDocument();
    });
    vi.mocked(importCloudProfile).mockResolvedValue({ status: 200, body: { error: false } });
  vi.mocked(deleteCloudProfile).mockResolvedValue({ error: false });
    fireEvent.click(screen.getByRole('button', { name: 'profile.cloud.import.nameTaken.replace' }));

    await waitFor(() => {
      expect(importCloudProfile).toHaveBeenLastCalledWith('other', 'p2', true, true);
    });
  });

  it('lists the apps a backup carries and asks before importing it', async () => {
    const withApps = {
      machines: [
        LIBRARY.machines[0],
        { ...LIBRARY.machines[1], profiles: [{ ...LIBRARY.machines[1].profiles[0], appIds: ['com.hellonexus.aquarium'] }] },
      ],
    };
    vi.mocked(fetchCloudLibrary).mockResolvedValue(withApps);
    vi.mocked(importCloudProfile).mockResolvedValue({ status: 200, body: { error: false } });
    renderSection();

    await waitFor(() => expect(screen.getByText(/profile\.cloud\.backup\.includes apps=Aquarium/)).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'profile.cloud.import.open' }));

    await waitFor(() => expect(screen.getByText('profile.restore.importTitle name=Default')).toBeInTheDocument());
    expect(importCloudProfile).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('switch'));
    fireEvent.click(screen.getByRole('button', { name: 'profile.restore.importAction' }));

    await waitFor(() => expect(importCloudProfile).toHaveBeenCalledWith('other', 'p2', false, false));
  });

  it('says so when a backup is refused for size', async () => {
    syncResult.mockReturnValue({ ...BASE_SYNC, syncNow: vi.fn().mockResolvedValue({ ok: false, msg: 'app_data_too_large' }) });
    renderSection();
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'profile.cloud.backup.syncNow' }).length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByRole('button', { name: 'profile.cloud.backup.syncNow' })[0]);
    await waitFor(() => expect(screen.getByText('profile.cloud.backup.error.tooLarge')).toBeInTheDocument());
  });

  it('turns Back up now into a check that takes no press once the backup lands', async () => {
    const syncNow = vi.fn().mockResolvedValue({ ok: true });
    syncResult.mockReturnValue({ ...BASE_SYNC, syncNow });
    renderSection();
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'profile.cloud.backup.syncNow' }).length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByRole('button', { name: 'profile.cloud.backup.syncNow' })[0]);
    const done = await screen.findByRole('button', { name: 'profile.cloud.backup.done' });
    expect(done).toBeDisabled();
    fireEvent.click(done);
    expect(syncNow).toHaveBeenCalledTimes(1);
  });

  it('leaves Back up now a button when the backup fails', async () => {
    syncResult.mockReturnValue({ ...BASE_SYNC, syncNow: vi.fn().mockResolvedValue({ ok: false }) });
    renderSection();
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'profile.cloud.backup.syncNow' }).length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByRole('button', { name: 'profile.cloud.backup.syncNow' })[0]);
    await screen.findByText('profile.cloud.backup.error.failed');
    expect(screen.queryByRole('button', { name: 'profile.cloud.backup.done' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'profile.cloud.backup.syncNow' })[0]).toBeEnabled();
  });

  it('marks the active local profile, as the local list does', async () => {
    renderSection();
    await waitFor(() => expect(screen.getByText('settings.profiles.active')).toBeInTheDocument());
    expect(screen.getAllByText('settings.profiles.active')).toHaveLength(1);
  });

  it('surfaces the local profile cap instead of failing silently', async () => {
    vi.mocked(importCloudProfile).mockResolvedValue({ status: 400, body: { error: true, msg: 'profile_limit_reached' } });
    renderSection();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'profile.cloud.import.open' })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'profile.cloud.import.open' }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('profile.cloud.import.error.limit');
    });
  });
});

describe('CloudProfilesSection backup that has no local profile', () => {
  // The user's scenario: everything backed up, then the local profile is
  // deleted. Its backup must offer restore + remove, not another backup.
  const ORPHANED = {
    machines: [{
      installId: 'this-one', hostname: 'T1', isThisMachine: true, lastSeenAt: 't',
      profiles: [{ profileId: 'deleted-locally', name: 'Gaming', revision: 2, sizeBytes: 10, updatedAt: 't' }],
    }],
  };

  it('offers import and remove instead of back up', async () => {
    vi.mocked(fetchCloudLibrary).mockResolvedValue(ORPHANED);
    renderSection();

    await waitFor(() => {
      expect(screen.getByText('profile.cloud.list.notOnThisComputer')).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'profile.cloud.import.open' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'profile.cloud.delete.action' })).toBeInTheDocument();
    // The local profile from the fixture keeps its own back-up row; the
    // orphaned backup is the one that must not offer one.
    const orphanRow = screen.getByText('profile.cloud.list.notOnThisComputer').closest('div');
    expect(orphanRow?.textContent).not.toContain('profile.cloud.backup.syncNow');
  });

  it('confirms before removing the backup and leaves the local profile alone', async () => {
    vi.mocked(fetchCloudLibrary).mockResolvedValue(ORPHANED);
    renderSection();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'profile.cloud.delete.action' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'profile.cloud.delete.action' }));
    await waitFor(() => {
      expect(screen.getByText('profile.cloud.delete.title')).toBeInTheDocument();
    });
    expect(deleteCloudProfile).not.toHaveBeenCalled();

    fireEvent.click(screen.getAllByRole('button', { name: 'profile.cloud.delete.action' })[1]);
    await waitFor(() => {
      expect(deleteCloudProfile).toHaveBeenCalledWith('this-one', 'deleted-locally');
    });
  });
});

/**
 * The three states a row for THIS computer can be in. Each one has a different
 * set of actions, and getting them wrong is what shipped broken twice: a
 * backup removed while the profile still existed made the row vanish, and the
 * replace prompt named the source profile instead of the local one it clashed
 * with.
 */
describe('CloudProfilesSection row states for this computer', () => {
  const localAndBackedUp = {
    machines: [{
      installId: 'this-one', hostname: 'T1', isThisMachine: true, lastSeenAt: 't',
      profiles: [{ profileId: 'p1', name: 'Main', revision: 1, sizeBytes: 10, updatedAt: 't' }],
    }],
  };
  const nothingBackedUp = {
    machines: [{
      installId: 'this-one', hostname: 'T1', isThisMachine: true, lastSeenAt: 't', profiles: [],
    }],
  };
  const backupOnly = {
    machines: [{
      installId: 'this-one', hostname: 'T1', isThisMachine: true, lastSeenAt: 't',
      profiles: [{ profileId: 'orphan', name: 'Gaming', revision: 1, sizeBytes: 10, updatedAt: 't' }],
    }],
  };

  function names(role: string) {
    return screen.queryAllByRole('button', { name: role });
  }

  it('local + backed up: back up and remove, no import', async () => {
    vi.mocked(fetchCloudLibrary).mockResolvedValue(localAndBackedUp);
    renderSection();

    await waitFor(() => expect(screen.getByText('Main')).toBeInTheDocument());
    expect(names('profile.cloud.backup.syncNow')).toHaveLength(1);
    expect(names('profile.cloud.delete.action')).toHaveLength(1);
    expect(names('profile.cloud.import.open')).toHaveLength(0);
  });

  it('local with no backup: back up only, nothing to remove or import', async () => {
    vi.mocked(fetchCloudLibrary).mockResolvedValue(nothingBackedUp);
    renderSection();

    // The local profile must still be listed - removing its backup previously
    // made the row disappear entirely.
    await waitFor(() => expect(screen.getByText('Main')).toBeInTheDocument());
    expect(names('profile.cloud.backup.syncNow')).toHaveLength(1);
    expect(names('profile.cloud.delete.action')).toHaveLength(0);
    expect(names('profile.cloud.import.open')).toHaveLength(0);
  });

  it('backup with no local profile: import and remove, no back up', async () => {
    vi.mocked(fetchCloudLibrary).mockResolvedValue(backupOnly);
    renderSection();

    await waitFor(() => expect(screen.getByText('Gaming')).toBeInTheDocument());
    expect(screen.getByText('profile.cloud.list.notOnThisComputer')).toBeInTheDocument();
    // PROFILES fixture still has local "Main", which keeps its own back-up row.
    expect(names('profile.cloud.import.open')).toHaveLength(1);
    expect(names('profile.cloud.delete.action')).toHaveLength(1);
  });
});

describe('CloudProfilesSection name conflict', () => {
  it('names the local profile that clashed, not the row that was clicked', async () => {
    // Importing "Default" from HYTEY70 lands as "Default (HYTEY70)" locally, so
    // that derived name is what clashes and what the prompt must say.
    vi.mocked(importCloudProfile).mockResolvedValueOnce({
      status: 409,
      body: { error: true, msg: 'profile_name_taken', name: 'Default (HYTEY70)' },
    });
    renderSection();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'profile.cloud.import.open' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'profile.cloud.import.open' }));

    await waitFor(() => {
      expect(screen.getByText(/name=Default \(HYTEY70\)/)).toBeInTheDocument();
    });
  });
});

describe('CloudProfilesSection reload token', () => {
  it('re-reads the library when the tab refresh control fires', async () => {
    const { rerender } = render(<CloudProfilesSection profiles={PROFILES} reloadToken={0} />);
    await waitFor(() => expect(fetchCloudLibrary).toHaveBeenCalledTimes(1));

    rerender(<CloudProfilesSection profiles={PROFILES} reloadToken={1} />);

    await waitFor(() => expect(fetchCloudLibrary).toHaveBeenCalledTimes(2));
  });
});

describe('CloudProfilesSection while another account\'s profiles await a decision', () => {
  it('lists nothing and offers the question instead', async () => {
    syncResult.mockReturnValue({ ...BASE_SYNC, libraryDecisionAccountId: 'acct-1' });
    renderSection();
    expect(screen.getByText('profile.library.decision.pending.title')).toBeTruthy();
    expect(screen.queryByText('Main')).toBeNull();
    expect(screen.queryByText('profile.cloud.backup.syncNow')).toBeNull();
    fireEvent.click(screen.getByText('profile.library.decision.pending.action'));
    expect(await screen.findByText('profile.library.decision.message account=alpha')).toBeTruthy();
  });

  it('takes the pending question from the profiles payload too, before the sync status has loaded', () => {
    const pendingProfiles = makeProfiles({ libraryDecisionAccountId: 'acct-1', profiles: [] });
    render(<CloudProfilesSection profiles={pendingProfiles} />);
    expect(screen.getByText('profile.library.decision.pending.title')).toBeTruthy();
  });
});
