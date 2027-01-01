import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProfilesTab } from './ProfilesTab';
import type { UseProfilesResult, UseProfileSharingResult } from '../../../hooks/useProfiles';
import type { ProfileAssignment, ProfileEntry, ProfileFetchResult, ProfileImportResult, ProfileResponse, SessionUser } from '../../../api/profiles';

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) => {
      let text = key;
      if (params) for (const [k, v] of Object.entries(params)) text += ` ${k}=${v}`;
      return text;
    },
  }),
}));

vi.mock('../../../hooks/useProfiles', async importOriginal => {
  const actual = await importOriginal<typeof import('../../../hooks/useProfiles')>();
  return {
    ...actual,
    useProfileSharing: () => ({
      config: { primaryProfileId: null, sharedCategories: [], allCategories: [] },
      loading: false,
      setPrimary: vi.fn(),
      setCategoryShared: vi.fn(),
      resetProfile: vi.fn(),
      resetCategory: vi.fn(),
      refresh: vi.fn(),
    } as unknown as UseProfileSharingResult),
  };
});

vi.mock('./SharingSection', () => ({ SharingSection: () => null }));

const { inspectProfileFile, fetchSessionAccounts } = vi.hoisted(() => ({ inspectProfileFile: vi.fn(), fetchSessionAccounts: vi.fn() }));
vi.mock('../../../api/profiles', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../api/profiles')>()),
  inspectProfileFile,
  fetchSessionAccounts,
}));

const PROFILE_A: ProfileEntry = { id: 'a', name: 'Gaming', createdAt: '', updatedAt: '' };
const PROFILE_B: ProfileEntry = { id: 'b', name: 'Work', createdAt: '', updatedAt: '' };

function ok(profile: ProfileEntry): ProfileFetchResult<ProfileResponse> {
  return { status: 200, body: { error: false, msg: 'Ok', profile } };
}

function taken(): ProfileFetchResult<ProfileResponse> {
  return { status: 409, body: { error: true, msg: 'profile_name_taken' } };
}

function done(result: ProfileFetchResult<ProfileResponse>): ProfileImportResult {
  return { kind: 'done', ...result };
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
    importProfile: vi.fn().mockResolvedValue(done(ok(PROFILE_A))),
    reorderProfiles: vi.fn(),
    refresh: vi.fn().mockResolvedValue(undefined),
    loading: false,
    ...overrides,
  };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('ProfilesTab create dialog', () => {
  it('disables the confirm button when typing an existing profile name (client-side check)', () => {
    const profiles = buildProfiles();
    render(<ProfilesTab profiles={profiles} onPreferencesChanged={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'profile.create' }));
    const input = screen.getByLabelText('profile.createPrompt');
    fireEvent.change(input, { target: { value: 'Work' } });

    expect(screen.getByText('profile.duplicateName')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'confirm.ok' })).toBeDisabled();
    expect(profiles.createProfile).not.toHaveBeenCalled();
  });

  it('is case-insensitive and trims when checking for a client-side collision', () => {
    const profiles = buildProfiles();
    render(<ProfilesTab profiles={profiles} onPreferencesChanged={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'profile.create' }));
    const input = screen.getByLabelText('profile.createPrompt');
    fireEvent.change(input, { target: { value: '  work  ' } });

    expect(screen.getByRole('button', { name: 'confirm.ok' })).toBeDisabled();
  });

  it('calls createProfile and closes the dialog on success', async () => {
    const profiles = buildProfiles();
    render(<ProfilesTab profiles={profiles} onPreferencesChanged={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'profile.create' }));
    fireEvent.change(screen.getByLabelText('profile.createPrompt'), { target: { value: 'Streaming' } });
    fireEvent.click(screen.getByRole('button', { name: 'confirm.ok' }));

    await waitFor(() => expect(profiles.createProfile).toHaveBeenCalledWith('Streaming'));
    await waitFor(() => expect(screen.queryByLabelText('profile.createPrompt')).not.toBeInTheDocument());
  });

  it('on a 409 profile_name_taken from the server, keeps the dialog open and shows the collision message', async () => {
    const profiles = buildProfiles({ createProfile: vi.fn().mockResolvedValue(taken()) });
    render(<ProfilesTab profiles={profiles} onPreferencesChanged={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'profile.create' }));
    const input = screen.getByLabelText('profile.createPrompt');
    fireEvent.change(input, { target: { value: 'Streaming' } });
    fireEvent.click(screen.getByRole('button', { name: 'confirm.ok' }));

    await waitFor(() => expect(profiles.createProfile).toHaveBeenCalledWith('Streaming'));
    await waitFor(() => expect(screen.getByText('profile.duplicateName')).toBeInTheDocument());
    expect(screen.getByLabelText('profile.createPrompt')).toBeInTheDocument();
  });
});

function enterRenameEdit(rowIndex: number): HTMLInputElement {
  const triggers = screen.getAllByLabelText('profile.rename');
  fireEvent.click(triggers[rowIndex]);
  const input = screen.getAllByLabelText('profile.rename').find(el => el.tagName === 'INPUT');
  if (!input) throw new Error('rename input did not appear');
  return input as HTMLInputElement;
}

describe('ProfilesTab rename', () => {
  it('shows an inline error and does not call renameProfile for a client-detected duplicate', () => {
    const profiles = buildProfiles();
    render(<ProfilesTab profiles={profiles} onPreferencesChanged={vi.fn()} />);

    const input = enterRenameEdit(0); // row 0 = profile 'a' (Gaming)
    fireEvent.change(input, { target: { value: 'Work' } }); // collides with profile 'b'
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(screen.getByText('profile.duplicateName')).toBeInTheDocument();
    expect(profiles.renameProfile).not.toHaveBeenCalled();
  });

  it('on a 409 profile_name_taken from the server, shows the inline collision message', async () => {
    const profiles = buildProfiles({ renameProfile: vi.fn().mockResolvedValue(taken()) });
    render(<ProfilesTab profiles={profiles} onPreferencesChanged={vi.fn()} />);

    const input = enterRenameEdit(0);
    fireEvent.change(input, { target: { value: 'Streaming' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => expect(profiles.renameProfile).toHaveBeenCalledWith('a', 'Streaming'));
    await waitFor(() => expect(screen.getByText('profile.duplicateName')).toBeInTheDocument());
  });

  it('clears a stale error once the field is committed to a non-colliding name', () => {
    const profiles = buildProfiles();
    render(<ProfilesTab profiles={profiles} onPreferencesChanged={vi.fn()} />);

    let input = enterRenameEdit(0);
    fireEvent.change(input, { target: { value: 'Work' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByText('profile.duplicateName')).toBeInTheDocument();

    input = enterRenameEdit(0);
    fireEvent.change(input, { target: { value: 'Streaming' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(screen.queryByText('profile.duplicateName')).not.toBeInTheDocument();
    expect(profiles.renameProfile).toHaveBeenCalledWith('a', 'Streaming');
  });
});

describe('ProfilesTab import', () => {
  beforeEach(() => { inspectProfileFile.mockReset().mockResolvedValue(null); });

  it('says so when the imported file carried a PC setup the service skipped', async () => {
    const result = { status: 200, body: { error: false, msg: 'Ok', profile: PROFILE_A, pcSetup: 'skipped_new_profile' } };
    const profiles = buildProfiles({ importProfile: vi.fn().mockResolvedValue(done(result)) });
    render(<ProfilesTab profiles={profiles} onPreferencesChanged={vi.fn()} />);

    const file = new File([JSON.stringify({ name: 'Gaming' })], 'profile.json', { type: 'application/json' });
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [file] } });

    const note = await screen.findByText('profile.importSetupSkipped');
    expect(note.closest('[data-tone]')).toHaveAttribute('data-tone', 'info');
  });

  it('says which devices a new-profile import filled with the file\'s LED wiring', async () => {
    const wiring = { outcome: 'filled' as const, restored: 2, absent: [], invalid: [], kept: ['openrgb-s-X-0'] };
    const result = { status: 200, body: { error: false, msg: 'Ok', profile: PROFILE_A, wiring } };
    const profiles = buildProfiles({ importProfile: vi.fn().mockResolvedValue(done(result)) });
    render(<ProfilesTab profiles={profiles} onPreferencesChanged={vi.fn()} />);

    const file = new File([JSON.stringify({ name: 'Gaming' })], 'profile.json', { type: 'application/json' });
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [file] } });

    const note = await screen.findByText('profile.importWiringFilledSome');
    expect(note.closest('[data-tone]')).toHaveAttribute('data-tone', 'info');
  });

  it('says so when the file carried LED wiring a new-profile import left alone', async () => {
    const wiring = { outcome: 'skipped_new_profile' as const, restored: 0, absent: [], invalid: [] };
    const result = { status: 200, body: { error: false, msg: 'Ok', profile: PROFILE_A, wiring } };
    const profiles = buildProfiles({ importProfile: vi.fn().mockResolvedValue(done(result)) });
    render(<ProfilesTab profiles={profiles} onPreferencesChanged={vi.fn()} />);

    const file = new File([JSON.stringify({ name: 'Gaming' })], 'profile.json', { type: 'application/json' });
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [file] } });

    const note = await screen.findByText('profile.importWiringSkipped');
    expect(note.closest('[data-tone]')).toHaveAttribute('data-tone', 'info');
  });

  it('after a replace, says so when some devices could not take the file\'s LED wiring, and stays quiet when all did', async () => {
    const partial = { outcome: 'applied' as const, restored: 3, absent: ['openrgb-s-X-0'], invalid: [] };
    const importProfile = vi.fn()
      .mockResolvedValueOnce(done(taken()))
      .mockResolvedValueOnce({ kind: 'done', status: 200, body: { error: false, msg: 'Ok', profile: PROFILE_A, wiring: partial } })
      .mockResolvedValue({ kind: 'done', status: 200, body: { error: false, msg: 'Ok', profile: PROFILE_A, wiring: { ...partial, absent: [] } } });
    const profiles = buildProfiles({ importProfile });
    render(<ProfilesTab profiles={profiles} onPreferencesChanged={vi.fn()} />);
    const file = new File([JSON.stringify({ name: 'Gaming' })], 'profile.json', { type: 'application/json' });
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;

    fireEvent.change(fileInput, { target: { files: [file] } });
    await waitFor(() => expect(screen.getByText('profile.importReplaceTitle')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'profile.importReplaceAction' }));
    expect(await screen.findByText('profile.importWiringPartial')).toBeInTheDocument();

    fireEvent.change(fileInput, { target: { files: [file] } });
    await waitFor(() => expect(importProfile).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(screen.queryByText('profile.importWiringPartial')).not.toBeInTheDocument());
  });

  it('on a 409 profile_name_taken, opens the replace confirm dialog instead of the inline error', async () => {
    const profiles = buildProfiles({ importProfile: vi.fn().mockResolvedValue(done(taken())) });
    render(<ProfilesTab profiles={profiles} onPreferencesChanged={vi.fn()} />);

    const file = new File([JSON.stringify({ name: 'Gaming' })], 'profile.json', { type: 'application/json' });
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => expect(profiles.importProfile).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByText('profile.importReplaceTitle')).toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'profile.importReplaceAction' })).toBeInTheDocument();
    expect(screen.queryByText('profile.importDuplicateName')).not.toBeInTheDocument();
  });

  it('confirming the replace dialog re-imports the same file with replace=true', async () => {
    const importProfile = vi.fn()
      .mockResolvedValueOnce(done(taken()))
      .mockResolvedValue(done(ok(PROFILE_A)));
    const profiles = buildProfiles({ importProfile });
    render(<ProfilesTab profiles={profiles} onPreferencesChanged={vi.fn()} />);

    const file = new File([JSON.stringify({ name: 'Gaming' })], 'profile.json', { type: 'application/json' });
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => expect(screen.getByText('profile.importReplaceTitle')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'profile.importReplaceAction' }));

    await waitFor(() => expect(importProfile).toHaveBeenCalledTimes(2));
    expect(importProfile).toHaveBeenNthCalledWith(2, file, true, true, 'drop', 'drop');
    expect(screen.queryByText('profile.importReplaceTitle')).not.toBeInTheDocument();
  });

  it('asks about privileged Deck actions, sends the answer, and keeps it for the replace after a name clash', async () => {
    const importProfile = vi.fn()
      .mockResolvedValueOnce({ kind: 'privileged', kinds: ['hotkey'] })
      .mockResolvedValueOnce(done(taken()))
      .mockResolvedValue(done(ok(PROFILE_A)));
    const profiles = buildProfiles({ importProfile });
    render(<ProfilesTab profiles={profiles} onPreferencesChanged={vi.fn()} />);
    const file = new File([JSON.stringify({ name: 'Gaming' })], 'profile.json', { type: 'application/json' });
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [file] } });

    fireEvent.click(await screen.findByRole('button', { name: 'presets.transfer.privileged.withThem' }));
    await waitFor(() => expect(screen.getByText('profile.importReplaceTitle')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'profile.importReplaceAction' }));

    await waitFor(() => expect(importProfile).toHaveBeenCalledTimes(3));
    expect(importProfile.mock.calls.map(c => c[3])).toEqual(['ask', 'keep', 'keep']);
  });

  it('asks about shared Deck keys before the privileged question, and keeps both answers for the replace', async () => {
    const importProfile = vi.fn()
      .mockResolvedValueOnce({ kind: 'deviceKeys' })
      .mockResolvedValueOnce({ kind: 'privileged', kinds: ['hotkey'] })
      .mockResolvedValueOnce(done(taken()))
      .mockResolvedValue(done(ok(PROFILE_A)));
    render(<ProfilesTab profiles={buildProfiles({ importProfile })} onPreferencesChanged={vi.fn()} />);
    const file = new File([JSON.stringify({ name: 'Gaming' })], 'profile.json', { type: 'application/json' });
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [file] } });

    fireEvent.click(await screen.findByRole('button', { name: 'profile.importDeviceKeysKeep' }));
    fireEvent.click(await screen.findByRole('button', { name: 'presets.transfer.privileged.withThem' }));
    await waitFor(() => expect(screen.getByText('profile.importReplaceTitle')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'profile.importReplaceAction' }));

    await waitFor(() => expect(importProfile).toHaveBeenCalledTimes(4));
    expect(importProfile.mock.calls.map(c => [c[3], c[4]])).toEqual([['ask', 'ask'], ['ask', 'keep'], ['keep', 'keep'], ['keep', 'keep']]);
  });

  it('keeping the shared Deck keys sends drop and asks nothing more when the service does not', async () => {
    const importProfile = vi.fn()
      .mockResolvedValueOnce({ kind: 'deviceKeys' })
      .mockResolvedValue(done(ok(PROFILE_A)));
    render(<ProfilesTab profiles={buildProfiles({ importProfile })} onPreferencesChanged={vi.fn()} />);
    const file = new File([JSON.stringify({ name: 'Gaming' })], 'profile.json', { type: 'application/json' });
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [file] } });

    fireEvent.click(await screen.findByRole('button', { name: 'profile.importDeviceKeysShared' }));

    await waitFor(() => expect(importProfile).toHaveBeenCalledTimes(2));
    expect(importProfile).toHaveBeenNthCalledWith(2, file, false, true, 'ask', 'drop');
    expect(screen.queryByText('presets.transfer.privileged.title')).not.toBeInTheDocument();
  });

  it('imports nothing when the shared Deck keys question is cancelled', async () => {
    const importProfile = vi.fn().mockResolvedValue({ kind: 'deviceKeys' });
    render(<ProfilesTab profiles={buildProfiles({ importProfile })} onPreferencesChanged={vi.fn()} />);
    const file = new File([JSON.stringify({ name: 'Gaming' })], 'profile.json', { type: 'application/json' });
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [file] } });

    fireEvent.click(await screen.findByRole('button', { name: 'confirm.cancel' }));
    await waitFor(() => expect(screen.queryByText('profile.importDeviceKeysTitle')).not.toBeInTheDocument());
    expect(importProfile).toHaveBeenCalledTimes(1);
  });

  it('imports nothing when the privileged question is cancelled', async () => {
    const importProfile = vi.fn().mockResolvedValue({ kind: 'privileged', kinds: ['text'] });
    const profiles = buildProfiles({ importProfile });
    render(<ProfilesTab profiles={profiles} onPreferencesChanged={vi.fn()} />);
    const file = new File([JSON.stringify({ name: 'Gaming' })], 'profile.json', { type: 'application/json' });
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [file] } });

    fireEvent.click(await screen.findByRole('button', { name: 'confirm.cancel' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'confirm.cancel' })).not.toBeInTheDocument());
    expect(importProfile).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('profile.importReplaceTitle')).not.toBeInTheDocument();
  });

  it('canceling the replace dialog closes it without re-importing', async () => {
    const profiles = buildProfiles({ importProfile: vi.fn().mockResolvedValue(done(taken())) });
    render(<ProfilesTab profiles={profiles} onPreferencesChanged={vi.fn()} />);

    const file = new File([JSON.stringify({ name: 'Gaming' })], 'profile.json', { type: 'application/json' });
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => expect(screen.getByText('profile.importReplaceTitle')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'confirm.cancel' }));

    expect(screen.queryByText('profile.importReplaceTitle')).not.toBeInTheDocument();
    expect(profiles.importProfile).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('profile.importDuplicateName')).not.toBeInTheDocument();
  });

  it('shows no error on a successful import', async () => {
    const profiles = buildProfiles();
    render(<ProfilesTab profiles={profiles} onPreferencesChanged={vi.fn()} />);

    const file = new File([JSON.stringify({ name: 'Gaming' })], 'profile.json', { type: 'application/json' });
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => expect(profiles.importProfile).toHaveBeenCalled());
    expect(screen.queryByText('profile.importDuplicateName')).not.toBeInTheDocument();
    expect(screen.queryByText('profile.importReplaceTitle')).not.toBeInTheDocument();
  });

  it('asks about app data when the file carries some, and imports without it when switched off', async () => {
    inspectProfileFile.mockResolvedValue({ name: 'Gaming', appIds: ['com.hellonexus.aquarium'], format: 'json' });
    const profiles = buildProfiles();
    render(<ProfilesTab profiles={profiles} onPreferencesChanged={vi.fn()} />);

    const file = new File(['{}'], 'Gaming.nexusprofile');
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [file] } });

    await waitFor(() => expect(screen.getByText('profile.restore.importTitle name=Gaming')).toBeInTheDocument());
    expect(profiles.importProfile).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('switch'));
    fireEvent.click(screen.getByRole('button', { name: 'profile.restore.importAction' }));

    await waitFor(() => expect(profiles.importProfile).toHaveBeenCalledWith(file, false, false, 'ask', 'ask'));
  });

  it('keeps the app-data choice through the replace dialog', async () => {
    inspectProfileFile.mockResolvedValue({ name: 'Gaming', appIds: ['com.hellonexus.aquarium'], format: 'json' });
    const importProfile = vi.fn().mockResolvedValueOnce(done(taken())).mockResolvedValue(done(ok(PROFILE_A)));
    render(<ProfilesTab profiles={buildProfiles({ importProfile })} onPreferencesChanged={vi.fn()} />);

    const file = new File(['{}'], 'Gaming.nexusprofile');
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [file] } });
    await waitFor(() => expect(screen.getByText('profile.restore.importTitle name=Gaming')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'profile.restore.importAction' }));

    await waitFor(() => expect(screen.getByText('profile.importReplaceTitle')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'profile.importReplaceAction' }));
    await waitFor(() => expect(importProfile).toHaveBeenNthCalledWith(2, file, true, true, 'drop', 'drop'));
  });
});

const ADMIN: SessionUser = { supported: true, userId: 'S-admin', displayName: 'Admin', isAdmin: true, assignedProfileId: null };
const STD: SessionUser = { supported: true, userId: 'S-std', displayName: 'Std', isAdmin: false, assignedProfileId: null };
const ACCOUNTS = [
  { userId: 'S-admin', name: 'admin', displayName: 'Admin', isAdmin: true },
  { userId: 'S-std', name: 'std', displayName: 'Std', isAdmin: false },
];
const assignedTo = (profileId: string, userId: string, displayName: string): ProfileAssignment =>
  ({ profileId, userId, displayName, accountAvailable: true });
const okAssign = { status: 200, body: { error: false, msg: 'Ok' } };

// The sortable wrapper owns the row role, so find a row by its rename control.
const cardOf = (row: number) => screen.getAllByLabelText('profile.rename')[row].closest('[aria-disabled], [class*="profileCard"]') as HTMLElement;

describe('ProfilesTab per-account assignment', () => {
  beforeEach(() => {
    fetchSessionAccounts.mockReset().mockResolvedValue({ status: 200, accounts: ACCOUNTS });
  });

  it('renders no assignment UI when the session is unsupported', () => {
    const profiles = buildProfiles({
      session: { ...STD, supported: false, userId: '', displayName: '' },
      assignments: [assignedTo('a', 'S-x', 'Other')],
    });
    render(<ProfilesTab profiles={profiles} onPreferencesChanged={vi.fn()} />);

    expect(screen.queryByLabelText(/settings.profiles.assign.label/)).not.toBeInTheDocument();
    expect(screen.queryByText(/settings.profiles.assign.assignedTo/)).not.toBeInTheDocument();
    expect(fetchSessionAccounts).not.toHaveBeenCalled();
  });

  it('shows the picker only to an admin and sets an assignment', async () => {
    const setAssignment = vi.fn().mockResolvedValue(okAssign);
    const profiles = buildProfiles({ session: ADMIN, assignments: [], setAssignment });
    render(<ProfilesTab profiles={profiles} onPreferencesChanged={vi.fn()} />);
    await waitFor(() => expect(fetchSessionAccounts).toHaveBeenCalled());

    fireEvent.click(screen.getByLabelText('settings.profiles.assign.label name=Work'));
    fireEvent.click(await screen.findByRole('option', { name: 'Std' }));

    await waitFor(() => expect(setAssignment).toHaveBeenCalledWith('b', 'S-std'));
  });

  it('clears the assignment when Nobody is picked', async () => {
    const clearAssignment = vi.fn().mockResolvedValue(okAssign);
    const profiles = buildProfiles({ session: ADMIN, assignments: [assignedTo('b', 'S-std', 'Std')], clearAssignment });
    render(<ProfilesTab profiles={profiles} onPreferencesChanged={vi.fn()} />);
    await waitFor(() => expect(fetchSessionAccounts).toHaveBeenCalled());

    fireEvent.click(screen.getByLabelText('settings.profiles.assign.label name=Work'));
    fireEvent.click(await screen.findByRole('option', { name: 'settings.profiles.assign.nobody' }));

    await waitFor(() => expect(clearAssignment).toHaveBeenCalledWith('b'));
  });

  it('on 409 user_already_assigned offers a move, then sends one atomic PUT with move', async () => {
    const setAssignment = vi.fn()
      .mockResolvedValueOnce({ status: 409, body: { error: true, msg: 'user_already_assigned', profileId: 'a' } })
      .mockResolvedValue(okAssign);
    const clearAssignment = vi.fn().mockResolvedValue(okAssign);
    const profiles = buildProfiles({ session: ADMIN, assignments: [assignedTo('a', 'S-std', 'Std')], setAssignment, clearAssignment });
    render(<ProfilesTab profiles={profiles} onPreferencesChanged={vi.fn()} />);
    await waitFor(() => expect(fetchSessionAccounts).toHaveBeenCalled());

    fireEvent.click(screen.getByLabelText('settings.profiles.assign.label name=Work'));
    fireEvent.click(await screen.findByRole('option', { name: 'Std' }));

    expect(await screen.findByText('settings.profiles.assign.moveTitle')).toBeInTheDocument();
    expect(setAssignment).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'settings.profiles.assign.moveAction' }));

    await waitFor(() => expect(setAssignment).toHaveBeenLastCalledWith('b', 'S-std', true));
    expect(clearAssignment).not.toHaveBeenCalled();
  });

  it('falls back to a generic account name in the move prompt when none is known', async () => {
    const setAssignment = vi.fn().mockResolvedValue({ status: 409, body: { error: true, msg: 'user_already_assigned', profileId: 'a' } });
    fetchSessionAccounts.mockResolvedValue({ status: 200, accounts: [{ userId: 'S-x', name: '', displayName: '', isAdmin: false }] });
    const profiles = buildProfiles({ session: ADMIN, assignments: [], setAssignment });
    render(<ProfilesTab profiles={profiles} onPreferencesChanged={vi.fn()} />);
    await waitFor(() => expect(fetchSessionAccounts).toHaveBeenCalled());

    fireEvent.click(screen.getByLabelText('settings.profiles.assign.label name=Work'));
    const options = await screen.findAllByRole('option');
    fireEvent.click(options[options.length - 1]);

    expect(await screen.findByText(/account=settings.profiles.assign.genericAccount/)).toBeInTheDocument();
  });

  it('shows a clear error when the service says admin_required', async () => {
    const setAssignment = vi.fn().mockResolvedValue({ status: 403, body: { error: true, msg: 'admin_required' } });
    const profiles = buildProfiles({ session: ADMIN, assignments: [], setAssignment });
    render(<ProfilesTab profiles={profiles} onPreferencesChanged={vi.fn()} />);
    await waitFor(() => expect(fetchSessionAccounts).toHaveBeenCalled());

    fireEvent.click(screen.getByLabelText('settings.profiles.assign.label name=Work'));
    fireEvent.click(await screen.findByRole('option', { name: 'Std' }));

    expect(await screen.findByText('settings.profiles.assign.errorAdmin')).toBeInTheDocument();
  });

  it('gives a non-admin a read-only label, no picker, and a locked card that does not switch', () => {
    const switchProfile = vi.fn().mockResolvedValue(null);
    const profiles = buildProfiles({ session: STD, assignments: [assignedTo('b', 'S-admin', 'Admin')], switchProfile });
    render(<ProfilesTab profiles={profiles} onPreferencesChanged={vi.fn()} />);

    expect(screen.queryByLabelText(/settings.profiles.assign.label/)).not.toBeInTheDocument();
    expect(fetchSessionAccounts).not.toHaveBeenCalled();
    expect(screen.getByText('settings.profiles.assign.assignedTo name=Admin')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'settings.profiles.assign.lockedLabel' })).toBeInTheDocument();

    const lockedCard = cardOf(1);
    expect(lockedCard).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(lockedCard);
    expect(switchProfile).not.toHaveBeenCalled();
  });

  it('does not lock a profile assigned to the console user', () => {
    const switchProfile = vi.fn().mockResolvedValue(null);
    const profiles = buildProfiles({ session: STD, assignments: [assignedTo('b', 'S-std', 'Std')], switchProfile });
    render(<ProfilesTab profiles={profiles} onPreferencesChanged={vi.fn()} />);

    expect(screen.queryByRole('img', { name: /assign.locked/ })).not.toBeInTheDocument();
    expect(cardOf(1)).not.toHaveAttribute('aria-disabled');
    fireEvent.click(cardOf(1));
    expect(switchProfile).toHaveBeenCalledWith('b');
  });

  it('treats a supported session with no console user as a non-admin: locks assigned profiles, no picker', () => {
    const switchProfile = vi.fn().mockResolvedValue(null);
    const none: SessionUser = { supported: true, userId: '', displayName: '', isAdmin: true, assignedProfileId: null };
    const profiles = buildProfiles({ session: none, assignments: [assignedTo('b', 'S-std', 'Std')], switchProfile });
    render(<ProfilesTab profiles={profiles} onPreferencesChanged={vi.fn()} />);

    expect(screen.queryByLabelText(/settings.profiles.assign.label/)).not.toBeInTheDocument();
    expect(fetchSessionAccounts).not.toHaveBeenCalled();
    expect(cardOf(1)).toHaveAttribute('aria-disabled', 'true');
    const lock = screen.getByRole('img', { name: 'settings.profiles.assign.lockedLabel' });
    expect(lock).toHaveAttribute('tabindex', '0');
    fireEvent.click(cardOf(1));
    expect(switchProfile).not.toHaveBeenCalled();
  });

  it('compares user ids case-insensitively', () => {
    const profiles = buildProfiles({ session: { ...STD, userId: 's-STD' }, assignments: [assignedTo('b', 'S-std', 'Std')] });
    render(<ProfilesTab profiles={profiles} onPreferencesChanged={vi.fn()} />);

    expect(cardOf(1)).not.toHaveAttribute('aria-disabled');
  });
});
