import type { ComponentProps } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProfileDropdown } from './ProfileDropdown';
import type { UseProfilesResult } from '../../../hooks/useProfiles';
import type { ProfileEntry, ProfileFetchResult, ProfileResponse } from '../../../api/profiles';

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) => {
      let text = key;
      if (params) for (const [k, v] of Object.entries(params)) text += ` ${k}=${v}`;
      return text;
    },
  }),
}));

const PROFILE_A: ProfileEntry = { id: 'a', name: 'Gaming', createdAt: '', updatedAt: '' };
const PROFILE_B: ProfileEntry = { id: 'b', name: 'Work', createdAt: '', updatedAt: '' };

function ok(profile: ProfileEntry): ProfileFetchResult<ProfileResponse> {
  return { status: 200, body: { error: false, msg: 'Ok', profile } };
}

function taken(): ProfileFetchResult<ProfileResponse> {
  return { status: 409, body: { error: true, msg: 'profile_name_taken' } };
}

function buildProfiles(overrides: Partial<UseProfilesResult> = {}): UseProfilesResult {
  return {
    profiles: [PROFILE_A, PROFILE_B],
    activeId: 'a',
    libraryDecisionAccountId: null,
    libraryRestorePending: false,
    forAccountId: null,
    switchProfile: vi.fn().mockResolvedValue(null),
    createProfile: vi.fn().mockResolvedValue(ok(PROFILE_A)),
    renameProfile: vi.fn().mockResolvedValue(ok(PROFILE_A)),
    deleteProfile: vi.fn().mockResolvedValue(undefined),
    exportProfile: vi.fn().mockResolvedValue(undefined),
    importProfile: vi.fn().mockResolvedValue(ok(PROFILE_A)),
    reorderProfiles: vi.fn(),
    refresh: vi.fn().mockResolvedValue(undefined),
    loading: false,
    ...overrides,
  };
}

function openDropdown(profiles: UseProfilesResult, extra: Partial<ComponentProps<typeof ProfileDropdown>> = {}) {
  render(
    <ProfileDropdown
      profiles={profiles}
      onPreferencesChanged={vi.fn()}
      onNavigateSettings={vi.fn()}
      {...extra}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: /profile.label/ }));
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('ProfileDropdown create dialog', () => {
  it('disables the confirm button for a client-detected duplicate name', () => {
    const profiles = buildProfiles();
    openDropdown(profiles);

    fireEvent.click(screen.getByRole('button', { name: /profile.create/ }));
    fireEvent.change(screen.getByLabelText('profile.createPrompt'), { target: { value: 'Work' } });

    expect(screen.getByText('profile.duplicateName')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'confirm.ok' })).toBeDisabled();
    expect(profiles.createProfile).not.toHaveBeenCalled();
  });

  it('on a 409 profile_name_taken from the server, keeps the dialog open and shows the collision message', async () => {
    const profiles = buildProfiles({ createProfile: vi.fn().mockResolvedValue(taken()) });
    openDropdown(profiles);

    fireEvent.click(screen.getByRole('button', { name: /profile.create/ }));
    const input = screen.getByLabelText('profile.createPrompt');
    fireEvent.change(input, { target: { value: 'Streaming' } });
    fireEvent.click(screen.getByRole('button', { name: 'confirm.ok' }));

    await waitFor(() => expect(profiles.createProfile).toHaveBeenCalledWith('Streaming'));
    await waitFor(() => expect(screen.getByText('profile.duplicateName')).toBeInTheDocument());
    expect(screen.getByLabelText('profile.createPrompt')).toBeInTheDocument();
  });
});

describe('ProfileDropdown refused create', () => {
  const submit = async (profiles: UseProfilesResult) => {
    openDropdown(profiles);
    fireEvent.click(screen.getByRole('button', { name: /profile.create/ }));
    fireEvent.change(screen.getByLabelText('profile.createPrompt'), { target: { value: 'Streaming' } });
    fireEvent.click(screen.getByRole('button', { name: 'confirm.ok' }));
    await waitFor(() => expect(profiles.createProfile).toHaveBeenCalledWith('Streaming'));
  };

  it('keeps the dialog and the typed name and says so when the request failed', async () => {
    const profiles = buildProfiles({ createProfile: vi.fn().mockResolvedValue({ status: 0, body: null }) });
    await submit(profiles);

    await waitFor(() => expect(screen.getByText('profile.createFailed')).toBeInTheDocument());
    expect(screen.getByLabelText('profile.createPrompt')).toHaveValue('Streaming');
    expect(profiles.switchProfile).not.toHaveBeenCalled();
  });

  it('keeps the dialog open without an inline error for a pending restore, whose notice is the toast', async () => {
    const profiles = buildProfiles({ createProfile: vi.fn().mockResolvedValue({ status: 409, body: { error: true, msg: 'library_restore_pending' } }) });
    await submit(profiles);

    expect(await screen.findByLabelText('profile.createPrompt')).toHaveValue('Streaming');
    expect(screen.queryByText('profile.createFailed')).toBeNull();
  });
});

describe('ProfileDropdown while the profiles are being restored', () => {
  it('says so and blocks create, so nothing can be refused', () => {
    openDropdown(buildProfiles({ profiles: [], libraryRestorePending: true }));

    expect(screen.getByText('profile.library.restoring.title')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /profile.create/ })).toBeDisabled();
  });

  it('shows no restore line when the flag is false', () => {
    openDropdown(buildProfiles());

    expect(screen.queryByText('profile.library.restoring.title')).toBeNull();
  });
});

describe('ProfileDropdown groups', () => {
  it('does not render import or export actions (moved to the Profiles settings page)', () => {
    const profiles = buildProfiles();
    openDropdown(profiles);

    expect(screen.queryByText('profile.import')).not.toBeInTheDocument();
    expect(screen.queryByText('profile.export')).not.toBeInTheDocument();
    expect(document.querySelector('input[type="file"]')).not.toBeInTheDocument();
  });

  it('labels the account entry with the Account group header when onNavigateAccount is provided', () => {
    const profiles = buildProfiles();
    openDropdown(profiles, { onNavigateAccount: vi.fn() });

    expect(screen.getByText('account.title')).toBeInTheDocument();
    expect(screen.getByText('profile.header')).toBeInTheDocument();
  });

  it('omits the Account group header when onNavigateAccount is not provided', () => {
    const profiles = buildProfiles();
    openDropdown(profiles);

    expect(screen.queryByText('account.title')).not.toBeInTheDocument();
    expect(screen.getByText('profile.header')).toBeInTheDocument();
  });
});

describe('ProfileDropdown account entry', () => {
  it('renders no account entry when onNavigateAccount is not provided', () => {
    const profiles = buildProfiles();
    openDropdown(profiles);

    expect(screen.queryByText('account.dropdown.logIn')).not.toBeInTheDocument();
  });

  it('signed out: shows a Log in row that navigates to the account page and closes', () => {
    const profiles = buildProfiles();
    const onNavigateAccount = vi.fn();
    openDropdown(profiles, { onNavigateAccount });

    fireEvent.click(screen.getByText('account.dropdown.logIn'));

    expect(onNavigateAccount).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('account.dropdown.logIn')).not.toBeInTheDocument();
  });

  it('signed in: shows the account avatar and username instead of the Log in row', () => {
    const profiles = buildProfiles();
    const onNavigateAccount = vi.fn();
    openDropdown(profiles, {
      onNavigateAccount, signedIn: true, accountUsername: 'nicola', accountInitial: 'N',
    });

    expect(screen.queryByText('account.dropdown.logIn')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('nicola'));

    expect(onNavigateAccount).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('nicola')).not.toBeInTheDocument();
  });

  it('signed in, with billing: a Billing row under the account opens Billing in one click and closes the menu', () => {
    const onNavigateAccount = vi.fn();
    const onNavigateBilling = vi.fn();
    openDropdown(buildProfiles(), { onNavigateAccount, onNavigateBilling, signedIn: true, accountUsername: 'nicola', accountInitial: 'N' });

    fireEvent.click(screen.getByRole('button', { name: 'account.tab.billing' }));

    expect(onNavigateBilling).toHaveBeenCalledTimes(1);
    expect(onNavigateAccount).not.toHaveBeenCalled();
    expect(screen.queryByText('nicola')).not.toBeInTheDocument();
  });

  it('has no Billing row without billing, and none while signed out even when billing is passed', () => {
    const signedIn = render(
      <ProfileDropdown profiles={buildProfiles()} onPreferencesChanged={vi.fn()} onNavigateSettings={vi.fn()} onNavigateAccount={vi.fn()} signedIn accountUsername="nicola" />,
    );
    fireEvent.click(screen.getByRole('button', { name: /profile.label/ }));
    expect(screen.queryByRole('button', { name: 'account.tab.billing' })).toBeNull();
    signedIn.unmount();

    openDropdown(buildProfiles(), { onNavigateAccount: vi.fn(), onNavigateBilling: vi.fn() });
    expect(screen.getByText('account.dropdown.logIn')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'account.tab.billing' })).toBeNull();
  });
});

describe('ProfileDropdown per-account locks', () => {
  const session = { supported: true, userId: 'S-std', displayName: 'Std', isAdmin: false, assignedProfileId: null };
  const owned = [{ profileId: 'b', userId: 'S-admin', displayName: 'Admin', accountAvailable: true }];

  it('shows a lock on a profile assigned to someone else and does not switch to it', () => {
    const profiles = buildProfiles({ session, assignments: owned });
    openDropdown(profiles);

    expect(screen.getByRole('img', { name: 'settings.profiles.assign.lockedLabel' })).toBeInTheDocument();
    const row = screen.getByText('Work').closest('button')!;
    expect(row).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(row);
    expect(profiles.switchProfile).not.toHaveBeenCalled();
  });

  it('shows no lock to an admin and switches normally', () => {
    const profiles = buildProfiles({ session: { ...session, isAdmin: true, userId: 'S-admin' }, assignments: owned });
    openDropdown(profiles);

    expect(screen.queryByRole('img', { name: 'settings.profiles.assign.lockedLabel' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Work'));
    expect(profiles.switchProfile).toHaveBeenCalledWith('b');
  });
});
