import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// A cold module graph per flavor is slow under load.
vi.setConfig({ testTimeout: 30_000 });

// The tab list is built when SettingsView loads, so each flavor gets a fresh module graph.
const build = vi.hoisted(() => ({ wingman: false }));
vi.mock('../../../lib/wingmanBuild', () => ({ get WINGMAN_BUILD() { return build.wingman; } }));
vi.mock('../../../lib/wingmanLazy', () => ({
  get WingmanTab() { return build.wingman ? () => <div data-testid="wingman-tab" /> : null; },
}));

vi.mock('./AiIntegrationSection', () => ({ AiIntegrationSection: () => <div data-testid="ai-integration" /> }));
vi.mock('./GeneralTab', () => ({ GeneralTab: () => <div data-testid="general-tab" /> }));
vi.mock('./AppearanceTab', () => ({ AppearanceTab: () => null }));
vi.mock('./LightingCoolingTab', () => ({ LightingCoolingTab: () => null }));
vi.mock('./MonitoringTab', () => ({ MonitoringTab: () => null }));
vi.mock('./HotkeysTab', () => ({ HotkeysTab: () => null }));
vi.mock('./DiscordPresenceSection', () => ({ DiscordPresenceSection: () => null }));
vi.mock('./SentrySection', () => ({ SentrySection: () => null }));
vi.mock('./LocalDataStoreSection', () => ({ LocalDataStoreSection: () => null }));
vi.mock('../../common/ImportCenter/ImportDialog', () => ({ ImportDialog: () => null }));
vi.mock('../ScreenTimeBrowse/ScreenTimeDataControl', () => ({ ScreenTimeDataControl: () => null }));
vi.mock('../../../api/migration', () => ({ fetchNexus2Status: vi.fn().mockResolvedValue(null) }));
vi.mock('../../../api/service', () => ({
  fetchService: vi.fn().mockResolvedValue(null),
  postService: vi.fn().mockResolvedValue(null),
  isRemoteOrigin: false,
  isRemotePaired: false,
}));
vi.mock('../../../hooks/useUiSettings', () => ({
  useUiSettings: () => ({ settings: { language: 'en', themeMode: 'dark', numberFormat: 'system' }, update: vi.fn(), reload: vi.fn() }),
  useFeatureFlags: () => ({ lighting: true, cooling: true, monitoring: true, diagnostics: true }),
}));
vi.mock('../../../lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

async function renderSettings(wingman: boolean, tab: string) {
  build.wingman = wingman;
  vi.resetModules();
  const { SettingsView } = await import('./SettingsView');
  return render(<SettingsView serviceOnline connectionState="online" platform="windows" tab={tab} onTabChange={() => {}} />);
}

beforeEach(() => { build.wingman = false; });

describe('Settings in the public flavor', () => {
  it('has no Wingman tab, and AI Integration sits under Privacy', async () => {
    await renderSettings(false, 'privacy');
    expect(screen.queryByText('wingman.title')).toBeNull();
    expect(screen.getByTestId('ai-integration')).toBeInTheDocument();
  });

  it('treats the Wingman tab URL like any unknown tab', async () => {
    await renderSettings(false, 'wingman');
    expect(screen.getByTestId('general-tab')).toBeInTheDocument();
    expect(screen.queryByTestId('wingman-tab')).toBeNull();
  });
});

describe('Settings in a Wingman build', () => {
  it('has the Wingman tab, and Privacy no longer carries AI Integration', async () => {
    await renderSettings(true, 'privacy');
    expect(screen.getByText('wingman.title')).toBeInTheDocument();
    expect(screen.queryByTestId('ai-integration')).toBeNull();
  });

  it('opens the Wingman tab', async () => {
    await renderSettings(true, 'wingman');
    expect(await screen.findByTestId('wingman-tab')).toBeInTheDocument();
  });
});
