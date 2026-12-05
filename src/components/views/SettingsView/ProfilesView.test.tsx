import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ProfilesView } from './ProfilesView';
import type { UseProfilesResult } from '../../../hooks/useProfiles';
import type { UseCloudAccountsResult } from '../../../hooks/useCloudAccounts';

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({
    language: 'en',
    t: (key: string) => key,
  }),
}));

vi.mock('./ProfilesTab', () => ({
  ProfilesTab: () => <div>LOCAL_PROFILES</div>,
}));
const accountsResult = vi.fn<() => UseCloudAccountsResult>(() => ({ activeAccountId: 'acct-1', activeAccount: null, loaded: true, refresh: vi.fn() }));
vi.mock('../../../hooks/useCloudAccounts', () => ({
  useCloudAccounts: () => accountsResult(),
}));

let reportLoading: ((loading: boolean) => void) | undefined;
vi.mock('./CloudProfilesSection', () => ({
  CloudProfilesSection: ({ reloadToken, onLoadingChange }: {
    reloadToken?: number;
    onLoadingChange?: (loading: boolean) => void;
  }) => {
    reportLoading = onLoadingChange;
    return <div>CLOUD_PROFILES token={String(reloadToken)}</div>;
  },
}));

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

function renderView(tab: string | null, onTabChange = vi.fn()) {
  render(
    <ProfilesView serviceOnline profiles={PROFILES} tab={tab} onTabChange={onTabChange} />,
  );
  return onTabChange;
}

describe('ProfilesView tabs', () => {
  it('shows local profiles by default and keeps cloud out of that page', () => {
    renderView(null);

    expect(screen.getByText('LOCAL_PROFILES')).toBeInTheDocument();
    expect(screen.queryByText(/CLOUD_PROFILES/)).not.toBeInTheDocument();
  });

  it('shows cloud management on its own tab', () => {
    renderView('cloud');

    expect(screen.getByText(/CLOUD_PROFILES/)).toBeInTheDocument();
    expect(screen.queryByText('LOCAL_PROFILES')).not.toBeInTheDocument();
  });

  it('reports the tab change so the route segment follows', () => {
    const onTabChange = renderView('local');

    fireEvent.click(screen.getByRole('tab', { name: 'profile.tab.cloud' }));

    expect(onTabChange).toHaveBeenCalledWith('cloud', expect.anything());
  });

  it('shows the pending question instead of the local list while another account\'s profiles await a decision', () => {
    const pending = makeProfiles({ profiles: [], libraryDecisionAccountId: 'acct-1' });
    render(<ProfilesView serviceOnline profiles={pending} tab="local" onTabChange={vi.fn()} />);

    expect(screen.getByText('profile.library.decision.pending.title')).toBeInTheDocument();
    expect(screen.queryByText('LOCAL_PROFILES')).not.toBeInTheDocument();
  });

  it('says the profiles are being restored, instead of an empty list, while the restore is pending', () => {
    const pending = makeProfiles({ profiles: [], libraryRestorePending: true });
    render(<ProfilesView serviceOnline profiles={pending} tab="local" onTabChange={vi.fn()} />);

    expect(screen.getByText('profile.library.restoring.title')).toBeInTheDocument();
    expect(screen.getByText('profile.library.restoring.hint')).toBeInTheDocument();
    expect(screen.queryByText('LOCAL_PROFILES')).not.toBeInTheDocument();
  });

  it('shows the list and no restore notice when the restore is not pending', () => {
    renderView('local');

    expect(screen.getByText('LOCAL_PROFILES')).toBeInTheDocument();
    expect(screen.queryByText('profile.library.restoring.title')).not.toBeInTheDocument();
  });

  it('falls back to local for an unknown route segment', () => {
    renderView('nonsense');

    expect(screen.getByText('LOCAL_PROFILES')).toBeInTheDocument();
  });

  it('keeps the cloud tab on a release build without dev tools', async () => {
    vi.resetModules();
    vi.doMock('../../../lib/devTools', () => ({ DEV_TOOLS: false }));
    try {
      const { ProfilesView: ReleaseProfilesView } = await import('./ProfilesView');
      render(<ReleaseProfilesView serviceOnline profiles={PROFILES} tab="cloud" onTabChange={vi.fn()} />);

      expect(screen.getByText(/CLOUD_PROFILES/)).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'profile.tab.cloud' })).toBeInTheDocument();
    } finally {
      vi.doUnmock('../../../lib/devTools');
    }
  });

  it('hides the cloud tab and its route outside official builds', async () => {
    vi.resetModules();
    vi.doMock('../../../lib/officialBuild', () => ({ OFFICIAL_BUILD: false }));
    try {
      const { ProfilesView: UnofficialProfilesView } = await import('./ProfilesView');
      render(<UnofficialProfilesView serviceOnline profiles={PROFILES} tab="cloud" onTabChange={vi.fn()} />);

      expect(screen.getByText('LOCAL_PROFILES')).toBeInTheDocument();
      expect(screen.queryByText(/CLOUD_PROFILES/)).not.toBeInTheDocument();
      expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    } finally {
      vi.doUnmock('../../../lib/officialBuild');
    }
  });
});

describe('ProfilesView cloud refresh', () => {
  it('hides the refresh control while signed out', () => {
    accountsResult.mockReturnValueOnce({ activeAccountId: null, activeAccount: null, loaded: true, refresh: vi.fn() });
    render(
      <ProfilesView serviceOnline profiles={PROFILES} tab="cloud" onTabChange={vi.fn()} />,
    );
    // Nothing to re-read signed out; the page is just the sign-in prompt.
    expect(screen.queryByRole('button', { name: 'profile.cloud.refresh' })).not.toBeInTheDocument();
  });

  it('spins only while a read is in flight', async () => {
    render(
      <ProfilesView serviceOnline profiles={PROFILES} tab="cloud" onTabChange={vi.fn()} />,
    );
    const button = () => screen.getByRole('button', { name: 'profile.cloud.refresh' });
    expect(button()).not.toHaveAttribute('data-loading');

    await act(async () => { reportLoading?.(true); });
    expect(button()).toHaveAttribute('data-loading', 'true');
    expect(button()).toBeDisabled();

    await act(async () => { reportLoading?.(false); });
    expect(button()).not.toHaveAttribute('data-loading');
    expect(button()).not.toBeDisabled();
  });

  it('bumps the reload token when the tab refresh control is pressed', () => {
    render(
      <ProfilesView serviceOnline profiles={PROFILES} tab="cloud" onTabChange={vi.fn()} />,
    );
    expect(screen.getByText(/token=0/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'profile.cloud.refresh' }));

    expect(screen.getByText(/token=1/)).toBeInTheDocument();
  });

  it('offers no refresh control on the local tab', () => {
    render(
      <ProfilesView serviceOnline profiles={PROFILES} tab="local" onTabChange={vi.fn()} />,
    );
    expect(screen.queryByRole('button', { name: 'profile.cloud.refresh' })).not.toBeInTheDocument();
  });
});
