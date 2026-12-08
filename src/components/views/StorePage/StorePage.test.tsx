import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { StorePage, notesBlocks } from './StorePage';
import type { StoreApp, StoreAppDetail } from '../../../api/store';

const i18n = vi.hoisted(() => ({ language: 'en' }));

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({
    language: i18n.language,
    t: (key: string, params?: Record<string, string | number>) => {
      let text = key;
      if (params) for (const [k, v] of Object.entries(params)) text += ` ${k}=${v}`;
      return text;
    },
  }),
}));

const fetchStoreApps = vi.fn();
const fetchStoreApp = vi.fn();
const installStoreApp = vi.fn();

vi.mock('../../../api/store', () => ({
  fetchStoreApps: (...args: unknown[]) => fetchStoreApps(...args),
  fetchStoreApp: (...args: unknown[]) => fetchStoreApp(...args),
  installStoreApp: (...args: unknown[]) => installStoreApp(...args),
}));

const openExternalUrl = vi.fn();

vi.mock('../../../sandbox/ui/openExternal', () => ({
  openExternalUrl: (...args: unknown[]) => openExternalUrl(...args),
}));

const installed: Array<{ id: string; version: string; iconUrl: string | null }> = [];

vi.mock('../SettingsView/Account/AccountSignInModal', () => ({
  AccountSignInModal: ({ open, onSignedIn }: { open: boolean; onSignedIn: () => void }) =>
    (open ? <button type="button" onClick={onSignedIn}>signed-in</button> : null),
}));

// What the registry holds once an install's reload lands, separate from `installed` so Install stays offered.
const registryListeners = new Set<() => void>();
const listings = new Map<string, { id: string; version: string; iconUrl: string | null; page?: boolean }>();

vi.mock('../../../widgets/marketplaceRegistry', () => ({
  getAllMarketplaceListings: () => installed,
  getMarketplaceListing: (id: string) => listings.get(id),
  // A load joins what is cached and never notifies; only a reload refetches, as a stale in-flight load would.
  loadMarketplaceApps: () => Promise.resolve(),
  reloadMarketplaceApps: () => { registryListeners.forEach(fn => fn()); return Promise.resolve(true); },
  subscribeMarketplaceRegistry: (fn: () => void) => { registryListeners.add(fn); return () => { registryListeners.delete(fn); }; },
  typeForMarketplace: (id: string) => `app:${id}`,
}));

const removal = vi.hoisted(() => ({ post: vi.fn(), removeEverywhere: vi.fn() }));
vi.mock('../../../api/service', () => ({
  resolveHttp: (u: string) => u,
  postService: (...args: unknown[]) => removal.post(...args),
}));
vi.mock('../../../api/storeUsage', () => ({
  findAppUsage: () => Promise.resolve({ places: [], total: 0 }),
  removeAppEverywhere: (...args: unknown[]) => removal.removeEverywhere(...args),
}));

const announceSidebarArrival = vi.fn();

vi.mock('../../../app/sidebarArrival', () => ({
  announceSidebarArrival: (...args: unknown[]) => announceSidebarArrival(...args),
}));

vi.mock('./InstallPlacementModal', () => ({
  InstallPlacementModal: ({ app: placed, onDone }: { app: { name: string }; onDone: () => void }) =>
    <button type="button" onClick={onDone}>{`placement ${placed.name}`}</button>,
}));

const version = {
  version: '1.0.2',
  sha256: 'a'.repeat(64),
  size: 12447,
  minNexusVersion: '',
  hasWidget: true,
  hasPage: false,
  requiresTouch: false,
  sizes: ['2x2'],
  surfaces: ['dashboard'],
  releasedAt: '2026-08-29T00:00:00Z',
};

const app: StoreApp = {
  id: 'com.hellonexus.aquarium',
  name: 'Aquarium',
  tagline: '',
  description: 'A pixel-art fish you can feed. Tap the water to drop food; the fish swims over, eats, and grows.',
  publisher: 'Nexus',
  category: 'other',
  iconUrl: null,
  rating: { average: 0, count: 0 },
  latest: version,
};

const detail: StoreAppDetail = {
  ...app,
  screenshots: [],
  versions: [{ version: '1.0.2', releasedAt: '2026-08-29T00:00:00Z', minNexusVersion: '' }],
};

beforeEach(() => {
  installed.length = 0;
  listings.clear();
  announceSidebarArrival.mockReset();
  fetchStoreApps.mockResolvedValue([app]);
  fetchStoreApp.mockResolvedValue(detail);
  installStoreApp.mockReset();
});

describe('StorePage storefront', () => {
  it('leads with the banner and features the first app, with no Apps heading for a one-app catalog', async () => {
    render(<StorePage />);

    expect(await screen.findByText('store.banner.title')).toBeInTheDocument();
    expect(screen.getByText('store.featured')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'store.section.apps' })).not.toBeInTheDocument();
  });

  it('lets an app icon fill its box and draws a tile only behind the placeholder', async () => {
    const iconUrl = 'https://assets.example/icon.svg';
    fetchStoreApps.mockResolvedValue([{ ...app, iconUrl }, { ...app, id: 'com.example.bare', name: 'Bare' }]);
    const { container } = render(<StorePage />);

    await screen.findByText('Bare');
    const icons = container.querySelectorAll(`img[src="${iconUrl}"]`);
    expect(icons.length).toBeGreaterThan(0);
    for (const img of icons) expect(img.parentElement?.hasAttribute('data-placeholder')).toBe(false);
    const empty = container.querySelectorAll('[data-placeholder]');
    expect(empty).toHaveLength(1);
    expect(empty[0].querySelector('img')).toBeNull();
  });

  it('falls back to the placeholder tile when an icon fails to load', async () => {
    const iconUrl = 'https://assets.example/missing.svg';
    fetchStoreApps.mockResolvedValue([{ ...app, iconUrl }]);
    const { container } = render(<StorePage />);

    await screen.findByText('store.featured');
    const img = container.querySelector(`img[src="${iconUrl}"]`);
    expect(img).not.toBeNull();
    fireEvent.error(img!);
    expect(container.querySelector(`img[src="${iconUrl}"]`)).toBeNull();
    expect(container.querySelectorAll('[data-placeholder]').length).toBeGreaterThan(0);
  });

  it('gives the featured app its whole tagline and the opening paragraph of its description', async () => {
    fetchStoreApps.mockResolvedValue([{ ...app, tagline: 'Fish. Eggs. Mild obsession.', description: 'First paragraph.\n\nSecond paragraph.' }]);
    render(<StorePage />);

    expect(await screen.findByText('Fish. Eggs. Mild obsession.')).toBeInTheDocument();
    expect(screen.getByText('First paragraph.')).toBeInTheDocument();
    expect(screen.queryByText(/Second paragraph/)).not.toBeInTheDocument();
  });

  it('lists the apps after the featured one under an Apps heading', async () => {
    fetchStoreApps.mockResolvedValue([app, { ...app, id: 'com.example.clock', name: 'Clock' }]);
    render(<StorePage />);

    expect(await screen.findByRole('heading', { name: 'store.section.apps' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Aquarium' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clock' })).toBeInTheDocument();
  });

  it('fans the featured app\'s screenshots, at most three', async () => {
    fetchStoreApp.mockResolvedValue({ ...detail, screenshots: ['/a.png', '/b.png', '/c.png', '/d.png'] });
    render(<StorePage />);

    expect(await screen.findByAltText('store.screenshotAlt name=Aquarium index=3')).toBeInTheDocument();
    expect(screen.queryByAltText('store.screenshotAlt name=Aquarium index=4')).not.toBeInTheDocument();
  });

  it('gives a row a short line from the app, never the publisher, and its own Install button', async () => {
    render(<StorePage />);

    // The subtitle is the first sentence only; the rest is what the description is for.
    expect(await screen.findByText('A pixel-art fish you can feed')).toBeInTheDocument();
    expect(screen.queryByText(/Tap the water/)).not.toBeInTheDocument();
    expect(screen.queryByText('Nexus')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'store.install' })).toBeInTheDocument();
    expect(screen.queryByText('store.noRatings')).not.toBeInTheDocument();
  });
});

describe('StorePage featured card', () => {
  it('opens the app page from anywhere on the card', async () => {
    render(<StorePage />);

    // The subtitle is card chrome, not a control: the container is the target.
    fireEvent.click(await screen.findByText('A pixel-art fish you can feed'));

    expect(await screen.findByText('store.spec.widget')).toBeInTheDocument();
    expect(screen.queryByText('store.banner.title')).not.toBeInTheDocument();
  });

  it('leaves a keyboard route to the app page: the title is a real control', async () => {
    render(<StorePage />);

    // The card's own onClick is mouse-only, so the title has to carry the keyboard path.
    fireEvent.click(await screen.findByRole('button', { name: 'Aquarium' }));

    expect(await screen.findByText('store.spec.widget')).toBeInTheDocument();
  });

  it('keeps Install from opening the page it sits on', async () => {
    installStoreApp.mockResolvedValue({ appId: app.id, version: '1.0.2', ok: true });
    render(<StorePage />);

    fireEvent.click(await screen.findByRole('button', { name: 'store.install' }));

    // Still the storefront: the click must not bubble to the card.
    expect(screen.getByText('store.banner.title')).toBeInTheDocument();
    await waitFor(() => expect(installStoreApp).toHaveBeenCalled());
  });
});

describe('StorePage row card', () => {
  const clock = { ...app, id: 'com.example.clock', name: 'Clock', description: 'A clock for your panel. It ticks.' };

  beforeEach(() => {
    fetchStoreApps.mockResolvedValue([app, clock]);
  });

  it('opens the app page from anywhere on a row past the featured app', async () => {
    render(<StorePage />);

    fireEvent.click(await screen.findByText('A clock for your panel'));

    expect(await screen.findByText('store.spec.widget')).toBeInTheDocument();
    expect(fetchStoreApp).toHaveBeenLastCalledWith('com.example.clock', { locale: 'en' });
  });

  it('leaves a keyboard route to the app page: the row title is a real control', async () => {
    render(<StorePage />);

    // The row card uses disableInteractiveRole, so its onClick is mouse-only.
    fireEvent.click(await screen.findByRole('button', { name: 'Clock' }));

    expect(await screen.findByText('store.spec.widget')).toBeInTheDocument();
  });

  it('keeps a row\'s Install from opening the page it sits on', async () => {
    installStoreApp.mockResolvedValue({ appId: clock.id, version: '1.0.2', ok: true });
    render(<StorePage />);

    const installs = await screen.findAllByRole('button', { name: 'store.install' });
    fireEvent.click(installs[1]);

    expect(screen.getByText('store.banner.title')).toBeInTheDocument();
    await waitFor(() => expect(installStoreApp).toHaveBeenCalledWith(expect.objectContaining({ id: clock.id })));
  });
});

describe('StorePage app page', () => {
  it('opens the sign-in dialog when the service refuses the install without an account', async () => {
    installStoreApp.mockResolvedValue({ appId: app.id, version: '1.0.2', ok: false, reason: 'sign_in_required' });
    render(<StorePage />);

    fireEvent.click(await screen.findByText('Aquarium'));
    fireEvent.click(await screen.findByRole('button', { name: 'store.install' }));

    // The dialog is stubbed in this file; its presence is the assertion.
    await waitFor(() => expect(screen.getByRole('button', { name: 'signed-in' })).toBeInTheDocument());
  });

  it('names the installed version, and never offers Delete here (that lives under Manage purchased apps)', async () => {
    installed.push({ id: app.id, version: '1.0.1', iconUrl: null });
    render(<StorePage tab={app.id} onTabChange={vi.fn()} />);

    expect(await screen.findByText('store.installedVersion version=1.0.1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'store.update' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'store.delete' })).not.toBeInTheDocument();
  });
});

describe('StorePage app page uninstall', () => {
  beforeEach(() => {
    removal.post.mockReset();
    removal.removeEverywhere.mockReset();
    removal.post.mockResolvedValue({ id: app.id, installed: false });
    removal.removeEverywhere.mockResolvedValue(0);
  });

  it('offers Uninstall only when the app is installed', async () => {
    const { unmount } = render(<StorePage tab={app.id} onTabChange={vi.fn()} />);
    expect(await screen.findByRole('button', { name: 'store.install' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'account.purchases.uninstall' })).not.toBeInTheDocument();
    unmount();

    installed.push({ id: app.id, version: '1.0.2', iconUrl: null });
    render(<StorePage tab={app.id} onTabChange={vi.fn()} />);
    expect(await screen.findByRole('button', { name: 'account.purchases.uninstall' })).toBeInTheDocument();
  });

  it('uninstalls nothing until confirmed, and Cancel leaves the app installed', async () => {
    installed.push({ id: app.id, version: '1.0.2', iconUrl: null });
    render(<StorePage tab={app.id} onTabChange={vi.fn()} />);

    fireEvent.click(await screen.findByRole('button', { name: 'account.purchases.uninstall' }));
    expect(await screen.findByText('store.removeTitle name=Aquarium')).toBeInTheDocument();
    expect(removal.post).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'confirm.cancel' }));
    await waitFor(() => expect(screen.queryByText('store.removeTitle name=Aquarium')).not.toBeInTheDocument());
    expect(removal.post).not.toHaveBeenCalled();
    expect(removal.removeEverywhere).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'store.installed' })).toBeInTheDocument();
  });

  it('shows Install again after the confirmed uninstall', async () => {
    installed.push({ id: app.id, version: '1.0.2', iconUrl: null });
    render(<StorePage tab={app.id} onTabChange={vi.fn()} />);

    fireEvent.click(await screen.findByRole('button', { name: 'account.purchases.uninstall' }));
    const dialog = await screen.findByRole('alertdialog');
    installed.length = 0;
    fireEvent.click(within(dialog).getByRole('button', { name: 'account.purchases.uninstall' }));

    await waitFor(() => expect(removal.post).toHaveBeenCalledWith('/apps-api/uninstall', { id: app.id }));
    expect(await screen.findByRole('button', { name: 'store.install' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'account.purchases.uninstall' })).not.toBeInTheDocument();
  });
});

describe('StorePage app page uninstall failure', () => {
  const openConfirm = async () => {
    installed.push({ id: app.id, version: '1.0.2', iconUrl: null });
    render(<StorePage tab={app.id} onTabChange={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'account.purchases.uninstall' }));
    return within(await screen.findByRole('alertdialog'));
  };

  beforeEach(() => {
    removal.post.mockReset();
    removal.removeEverywhere.mockReset();
    removal.removeEverywhere.mockResolvedValue(0);
  });

  it.each([
    ['an error response', () => removal.post.mockResolvedValue({ id: app.id, installed: false, error: 'nope' })],
    ['a thrown request', () => removal.post.mockRejectedValue(new Error('offline'))],
    ['no response', () => removal.post.mockResolvedValue(null)],
  ])('keeps the widgets, the modal and the app on %s, and can retry', async (_name, arrange) => {
    arrange();
    const dialog = await openConfirm();
    fireEvent.click(dialog.getByRole('button', { name: 'account.purchases.uninstall' }));

    expect(await dialog.findByText('store.removeFailed name=Aquarium')).toBeInTheDocument();
    expect(removal.removeEverywhere).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'store.installed' })).toBeInTheDocument();
    await waitFor(() => expect(dialog.getByRole('button', { name: 'account.purchases.uninstall' })).toBeEnabled());
  });
});

describe('StorePage hardware-gated app', () => {
  const gated = (matched?: boolean): StoreApp => ({
    ...app,
    hardware: { name: 'HYTE Y70TI', url: 'https://hyte.com/y70ti', ...(matched === undefined ? {} : { matched }) } as StoreApp['hardware'],
  });

  beforeEach(() => openExternalUrl.mockReset());

  const lead: StoreApp = { ...app, id: 'com.example.lead', name: 'Lead' };

  it('gives a gated app its own full-width card with no action, and keeps it out of the grid', async () => {
    fetchStoreApps.mockResolvedValue([lead, gated(false)]);
    render(<StorePage />);

    expect(await screen.findAllByText('store.featured')).toHaveLength(2);
    expect(screen.queryByRole('heading', { name: 'store.section.apps' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'store.install' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'store.viewProduct' })).not.toBeInTheDocument();
  });

  it('keeps the lead card for an app without hardware when a gated app sorts first', async () => {
    fetchStoreApps.mockResolvedValue([{ ...gated(false), name: 'Gated' }, lead, { ...app, id: 'com.example.other', name: 'Other' }]);
    render(<StorePage />);

    const cards = await screen.findAllByText('store.featured');
    expect(cards).toHaveLength(2);
    const [first, second] = cards.map(c => c.closest('section') as HTMLElement);
    expect(within(first).getByRole('button', { name: 'Lead' })).toBeInTheDocument();
    expect(within(second).getByRole('button', { name: 'Gated' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'store.section.apps' })).toBeInTheDocument();
  });

  it('lists an app this build is too old for, naming the Nexus version it needs in place of Install', async () => {
    const tooNew = { ...app, latest: null, requiresNexus: '3.1.12' };
    fetchStoreApps.mockResolvedValue([tooNew]);
    fetchStoreApp.mockResolvedValue({ ...detail, ...tooNew });
    const { unmount } = render(<StorePage />);

    expect(await screen.findByText('store.requiresNexus version=3.1.12')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'store.install' })).not.toBeInTheDocument();
    unmount();

    render(<StorePage tab={app.id} onTabChange={vi.fn()} />);
    expect(await screen.findByText('store.requiresNexus version=3.1.12')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'store.install' })).not.toBeInTheDocument();
  });

  it('keeps an installed app Installed when this build is too old for its current release', async () => {
    installed.push({ id: app.id, version: '1.0.0', iconUrl: null });
    const tooNew = { ...app, latest: null, requiresNexus: '3.1.12' };
    fetchStoreApps.mockResolvedValue([tooNew]);
    fetchStoreApp.mockResolvedValue({ ...detail, ...tooNew });
    render(<StorePage tab={app.id} onTabChange={vi.fn()} />);

    expect(await screen.findByRole('button', { name: 'store.installed' })).toBeDisabled();
    expect(screen.queryByText('store.requiresNexus version=3.1.12')).not.toBeInTheDocument();
  });

  it('swaps Install for a product button and a requirement line on the app page when the hardware is absent', async () => {
    fetchStoreApps.mockResolvedValue([gated(false)]);
    fetchStoreApp.mockResolvedValue({ ...detail, ...gated(false) });
    render(<StorePage tab={app.id} onTabChange={vi.fn()} />);

    const button = await screen.findByRole('button', { name: 'store.viewProduct' });
    expect(screen.queryByRole('button', { name: 'store.install' })).not.toBeInTheDocument();
    expect(screen.getByText('store.requiresHardware name=HYTE Y70TI')).toBeInTheDocument();
    fireEvent.click(button);
    expect(openExternalUrl).toHaveBeenCalledWith('https://hyte.com/y70ti');
  });

  it('treats a missing matched flag as unmatched', async () => {
    fetchStoreApps.mockResolvedValue([gated()]);
    fetchStoreApp.mockResolvedValue({ ...detail, ...gated() });
    render(<StorePage tab={app.id} onTabChange={vi.fn()} />);

    expect(await screen.findByRole('button', { name: 'store.viewProduct' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'store.install' })).not.toBeInTheDocument();
  });

  it('offers Install when the hardware is attached', async () => {
    fetchStoreApps.mockResolvedValue([gated(true)]);
    render(<StorePage />);

    expect(await screen.findByRole('button', { name: 'store.install' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'store.viewProduct' })).not.toBeInTheDocument();
  });

  it('opens the app page from the gated card, where the gate shows', async () => {
    fetchStoreApps.mockResolvedValue([gated(false)]);
    fetchStoreApp.mockResolvedValue({ ...detail, ...gated(false) });
    render(<StorePage />);

    fireEvent.click(await screen.findByText('Aquarium'));
    expect(await screen.findByRole('button', { name: 'store.viewProduct' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'store.install' })).not.toBeInTheDocument();
  });

  it('keeps an installed copy on Update and shows Retry when the update is refused for missing hardware', async () => {
    installed.push({ id: app.id, version: '1.0.1', iconUrl: null });
    fetchStoreApps.mockResolvedValue([gated(false)]);
    fetchStoreApp.mockResolvedValue({ ...detail, ...gated(false) });
    installStoreApp.mockResolvedValue({ appId: app.id, version: '1.0.2', ok: false, reason: 'hardware_required' });
    render(<StorePage tab={app.id} onTabChange={vi.fn()} />);

    fireEvent.click(await screen.findByRole('button', { name: 'store.update' }));

    expect(await screen.findByRole('button', { name: 'store.retry' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'store.viewProduct' })).not.toBeInTheDocument();
  });

  it('explains a hardware_required refusal and keeps the product link', async () => {
    fetchStoreApps.mockResolvedValue([gated(true)]);
    installStoreApp.mockResolvedValue({ appId: app.id, version: '1.0.2', ok: false, reason: 'hardware_required' });
    render(<StorePage />);

    fireEvent.click(await screen.findByRole('button', { name: 'store.install' }));

    expect(await screen.findByText('store.hardwareRequired name=HYTE Y70TI')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'store.viewProduct' })).toBeInTheDocument();
  });
});

describe('StorePage app page layout', () => {
  it('reads the capabilities as a highlight strip, not a definition table', async () => {
    render(<StorePage tab={app.id} onTabChange={vi.fn()} />);

    expect(await screen.findByText('store.spec.widget')).toBeInTheDocument();
    expect(screen.getByText('store.value.hasFeature')).toBeInTheDocument();
    expect(screen.getByText('2x2')).toBeInTheDocument();
    expect(screen.getByText('store.value.touchAny')).toBeInTheDocument();
    expect(screen.getByText('1.0.2')).toBeInTheDocument();
  });

  it('lists the round tile as the 2x2 every 2x2 widget already covers', async () => {
    fetchStoreApp.mockResolvedValue({
      ...detail,
      latest: { ...version, sizes: ['2x2', '4x2', '2x2round'] },
    });
    render(<StorePage tab={app.id} onTabChange={vi.fn()} />);

    expect(await screen.findByText('2x2, 4x2')).toBeInTheDocument();
    expect(screen.queryByText(/2x2round/)).not.toBeInTheDocument();
  });

  it('appends the free-resize note to the sizes of a freeform app', async () => {
    fetchStoreApp.mockResolvedValue({
      ...detail,
      latest: { ...version, sizes: ['2x2', '4x2'], freeform: true },
    });
    render(<StorePage tab={app.id} onTabChange={vi.fn()} />);

    expect(await screen.findByText('2x2, 4x2, store.value.freeform')).toBeInTheDocument();
  });

  it('omits the sizes cell for an app that declares no widget', async () => {
    fetchStoreApp.mockResolvedValue({
      ...detail,
      latest: { ...version, hasWidget: false, sizes: [] },
    });
    render(<StorePage tab={app.id} onTabChange={vi.fn()} />);

    expect(await screen.findByText('store.value.noFeature')).toBeInTheDocument();
    expect(screen.queryByText('store.spec.widgetSizes')).not.toBeInTheDocument();
  });

  it('shows no subtitle for an app with no tagline, rather than repeating its description', async () => {
    render(<StorePage tab={app.id} onTabChange={vi.fn()} />);

    await screen.findByText('store.spec.widget');
    // The description block carries this sentence; the hero must not also.
    expect(screen.getAllByText(/A pixel-art fish you can feed/)).toHaveLength(1);
  });

  it('names each screenshot and puts the full description below them, each under its heading', async () => {
    fetchStoreApp.mockResolvedValue({
      ...detail,
      screenshots: ['/apps-api/store/media/com.hellonexus.aquarium/media/one.png'],
    });
    render(<StorePage tab={app.id} onTabChange={vi.fn()} />);

    expect(await screen.findByAltText('store.screenshotAlt name=Aquarium index=1')).toBeInTheDocument();
    expect(screen.getByText(/Tap the water/)).toBeInTheDocument();
    const headings = screen.getAllByRole('heading', { level: 2 }).map(h => h.textContent);
    expect(headings).toEqual(['store.section.preview', 'store.section.description']);
  });

  it('lets the reader select the app name and the description, which the app chrome otherwise blocks', async () => {
    fetchStoreApp.mockResolvedValue(detail);
    render(<StorePage tab={app.id} onTabChange={vi.fn()} />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Aquarium' })).toHaveClass('selectable');
    expect(screen.getByText(/Tap the water/)).toHaveClass('selectable');
  });

  it('shows a screenshot arrow only toward screenshots past that edge', async () => {
    const proto = HTMLElement.prototype;
    const saved = ['clientWidth', 'scrollWidth'].map(k => [k, Object.getOwnPropertyDescriptor(proto, k)] as const);
    Object.defineProperty(proto, 'clientWidth', { configurable: true, get: () => 800 });
    Object.defineProperty(proto, 'scrollWidth', { configurable: true, get: () => 1600 });
    const scrollBy = vi.fn();
    proto.scrollBy = scrollBy;
    try {
      fetchStoreApp.mockResolvedValue({ ...detail, screenshots: ['/a.png', '/b.png', '/c.png', '/d.png'] });
      render(<StorePage tab={app.id} onTabChange={vi.fn()} />);

      fireEvent.click(await screen.findByRole('button', { name: 'common.pager.next' }));
      expect(scrollBy).toHaveBeenCalledWith({ left: 720, behavior: 'smooth' });
      expect(screen.queryByRole('button', { name: 'common.pager.prev' })).not.toBeInTheDocument();

      const row = screen.getByAltText('store.screenshotAlt name=Aquarium index=1').parentElement!;
      row.scrollLeft = 800;
      fireEvent.scroll(row);
      const prev = await screen.findByRole('button', { name: 'common.pager.prev' });
      expect(screen.queryByRole('button', { name: 'common.pager.next' })).not.toBeInTheDocument();
      // The pressed arrow unmounted at the end, so focus lands on the other one instead of the body.
      expect(document.activeElement).toBe(prev);

      // Later scrolling never pulls focus back from wherever the user moved it.
      const install = screen.getByRole('button', { name: 'store.install' });
      install.focus();
      row.scrollLeft = 790;
      fireEvent.scroll(row);
      row.scrollLeft = 800;
      fireEvent.scroll(row);
      expect(document.activeElement).toBe(install);
    } finally {
      for (const [k, d] of saved) if (d) Object.defineProperty(proto, k, d); else delete (proto as unknown as Record<string, unknown>)[k];
      delete (proto as Partial<HTMLElement>).scrollBy;
    }
  });

  it('shows no Preview heading for an app without screenshots', async () => {
    render(<StorePage tab={app.id} onTabChange={vi.fn()} />);

    expect(await screen.findByText('store.section.description')).toBeInTheDocument();
    expect(screen.queryByText('store.section.preview')).not.toBeInTheDocument();
  });

  it('links a URL in the description, without its trailing period, through the system browser', async () => {
    fetchStoreApp.mockResolvedValue({
      ...detail,
      description: 'Feed the fish.\n\nGet the tank at https://example.com/tank.',
    });
    render(<StorePage tab={app.id} onTabChange={vi.fn()} />);

    const link = await screen.findByRole('link', { name: 'https://example.com/tank' });
    expect(link).toHaveAttribute('href', 'https://example.com/tank');
    fireEvent.click(link);
    expect(openExternalUrl).toHaveBeenCalledWith('https://example.com/tank');

    openExternalUrl.mockClear();
    const middle = new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 });
    fireEvent(link, middle);
    expect(middle.defaultPrevented).toBe(true);
    expect(openExternalUrl).toHaveBeenCalledWith('https://example.com/tank');
  });
});

describe('StorePage subtitle', () => {
  it('never abbreviates the line: the card clips its own width in CSS', async () => {
    fetchStoreApps.mockResolvedValue([{
      ...app,
      description: 'Ninomae Inanis as an interactive character companion that lives on the panel',
    }]);
    render(<StorePage />);

    expect(await screen.findByText(
      'Ninomae Inanis as an interactive character companion that lives on the panel',
    )).toBeInTheDocument();
  });

  it('prefers a tagline the app set over its description', async () => {
    fetchStoreApps.mockResolvedValue([{ ...app, tagline: 'Feed the fish' }]);
    render(<StorePage />);

    expect(await screen.findByText('Feed the fish')).toBeInTheDocument();
  });
});

describe('StorePage against an older catalog', () => {
  it('renders a card when the catalog omits description entirely', async () => {
    // The deployed catalog predates the field; a client that assumes a string
    // throws on the first card and takes the whole page with it.
    const noDescription: Partial<StoreApp> = { ...app };
    delete noDescription.description;
    fetchStoreApps.mockResolvedValue([noDescription]);
    render(<StorePage />);

    expect(await screen.findByText('Aquarium')).toBeInTheDocument();
  });
});

describe('StorePage after a fresh install', () => {
  const freshInstall = async (latest: Partial<typeof version>, page: boolean) => {
    fetchStoreApps.mockResolvedValue([{ ...app, latest: { ...version, ...latest } }]);
    listings.set(app.id, { id: app.id, version: '1.0.2', iconUrl: null, page });
    installStoreApp.mockResolvedValue({ appId: app.id, version: '1.0.2', ok: true });
    render(<StorePage />);
    fireEvent.click(await screen.findByRole('button', { name: 'store.install' }));
  };

  it('asks where a widget-only app goes and docks nothing', async () => {
    await freshInstall({ hasWidget: true, hasPage: false }, false);

    expect(await screen.findByRole('button', { name: 'placement Aquarium' })).toBeInTheDocument();
    expect(announceSidebarArrival).not.toHaveBeenCalled();
  });

  it('docks a page-only app with a double shine and asks nothing', async () => {
    await freshInstall({ hasWidget: false, hasPage: true }, true);

    await waitFor(() => expect(announceSidebarArrival).toHaveBeenCalledWith(
      `app:${app.id}`, { enter: true, shines: 2, onRevealed: undefined },
    ));
    expect(screen.queryByRole('button', { name: 'placement Aquarium' })).not.toBeInTheDocument();
  });

  it('docks a page-and-widget app first, asks once the shine ends, and shines the row again once answered', async () => {
    await freshInstall({ hasWidget: true, hasPage: true }, true);

    await waitFor(() => expect(announceSidebarArrival).toHaveBeenCalledWith(
      `app:${app.id}`, expect.objectContaining({ enter: true, shines: 1 }),
    ));
    expect(screen.queryByRole('button', { name: 'placement Aquarium' })).not.toBeInTheDocument();
    act(() => { (announceSidebarArrival.mock.calls[0][1] as { onRevealed: () => void }).onRevealed(); });
    fireEvent.click(await screen.findByRole('button', { name: 'placement Aquarium' }));

    expect(announceSidebarArrival).toHaveBeenLastCalledWith(`app:${app.id}`, { enter: false });
    expect(screen.queryByRole('button', { name: 'placement Aquarium' })).not.toBeInTheDocument();
  });

  it('asks about a second install only after the first is answered', async () => {
    const clock = { ...app, id: 'com.example.clock', name: 'Clock' };
    fetchStoreApps.mockResolvedValue([app, clock]);
    installStoreApp.mockImplementation(({ id }: { id: string }) => Promise.resolve({ appId: id, version: '1.0.2', ok: true }));
    render(<StorePage />);

    const installs = await screen.findAllByRole('button', { name: 'store.install' });
    fireEvent.click(installs[0]);
    fireEvent.click(installs[1]);

    fireEvent.click(await screen.findByRole('button', { name: 'placement Aquarium' }));
    expect(await screen.findByRole('button', { name: 'placement Clock' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'placement Aquarium' })).not.toBeInTheDocument();
  });

  it('neither asks nor docks on an update', async () => {
    installed.push({ id: app.id, version: '1.0.1', iconUrl: null });
    listings.set(app.id, { id: app.id, version: '1.0.2', iconUrl: null, page: true });
    installStoreApp.mockResolvedValue({ appId: app.id, version: '1.0.2', ok: true });
    render(<StorePage />);

    fireEvent.click(await screen.findByRole('button', { name: 'store.update' }));

    // Re-enabled once the install settles, which is when a fresh install would dock and ask.
    await waitFor(() => expect(screen.getByRole('button', { name: 'store.update' })).toBeEnabled());
    expect(installStoreApp).toHaveBeenCalled();
    expect(announceSidebarArrival).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'placement Aquarium' })).not.toBeInTheDocument();
  });
});

describe('StorePage sign-in', () => {
  it('signs the whole app in, not just the install: the shared account state is refreshed', async () => {
    installStoreApp.mockResolvedValueOnce({ appId: app.id, version: '1.0.2', ok: false, reason: 'sign_in_required' });
    installStoreApp.mockResolvedValueOnce({ appId: app.id, version: '1.0.2', ok: true });
    const accounts = { activeAccountId: null, activeAccount: null, loaded: true, refresh: vi.fn().mockResolvedValue(undefined) };
    render(<StorePage tab={app.id} onTabChange={vi.fn()} accounts={accounts} />);

    fireEvent.click(await screen.findByRole('button', { name: 'store.install' }));
    fireEvent.click(await screen.findByRole('button', { name: 'signed-in' }));

    await waitFor(() => expect(accounts.refresh).toHaveBeenCalled());
    await waitFor(() => expect(installStoreApp).toHaveBeenCalledTimes(2));
  });
});

describe('StorePage launch day', () => {
  const inDays = (days: number) => new Date(Date.now() + days * 86400_000).toISOString();
  const launchText = (iso: string) => {
    const at = new Date(iso);
    const year = at.getFullYear() === new Date().getFullYear() ? undefined : 'numeric';
    return at.toLocaleString('en', { month: 'long', day: 'numeric', year, hour: 'numeric', minute: '2-digit' });
  };

  it('replaces Install with the launch day for an app that is not out yet', async () => {
    const at = inDays(30);
    fetchStoreApps.mockResolvedValue([{ ...app, releaseDate: at }]);
    render(<StorePage />);

    const day = launchText(at);
    expect(await screen.findByText(`store.comingSoon date=${day}`)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'store.install' })).not.toBeInTheDocument();
  });

  it('carries the launch day onto the app page too', async () => {
    const at = inDays(30);
    fetchStoreApp.mockResolvedValue({ ...detail, releaseDate: at });
    render(<StorePage tab={app.id} onTabChange={vi.fn()} />);

    const day = launchText(at);
    expect(await screen.findByText(`store.comingSoon date=${day}`)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'store.install' })).not.toBeInTheDocument();
  });

  it('offers Install again once the launch day has passed', async () => {
    fetchStoreApps.mockResolvedValue([{ ...app, releaseDate: inDays(-1) }]);
    render(<StorePage />);

    expect(await screen.findByRole('button', { name: 'store.install' })).toBeInTheDocument();
  });

  it('swaps in Install at the launch moment on a page left open', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      fetchStoreApps.mockResolvedValue([{ ...app, releaseDate: inDays(1) }]);
      render(<StorePage />);
      expect(await screen.findByText(/^store\.comingSoon/)).toBeInTheDocument();

      await act(async () => { vi.advanceTimersByTime(86400_000 + 1000); });

      expect(await screen.findByRole('button', { name: 'store.install' })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps waiting for a launch beyond the longest single timeout', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      fetchStoreApps.mockResolvedValue([{ ...app, releaseDate: inDays(30) }]);
      render(<StorePage />);
      expect(await screen.findByText(/^store\.comingSoon/)).toBeInTheDocument();

      await act(async () => { vi.advanceTimersByTime(25 * 86400_000); });
      expect(screen.queryByRole('button', { name: 'store.install' })).not.toBeInTheDocument();
      await act(async () => { vi.advanceTimersByTime(5 * 86400_000 + 1000); });

      expect(await screen.findByRole('button', { name: 'store.install' })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('offers Install for an app that never set a launch day', async () => {
    fetchStoreApps.mockResolvedValue([{ ...app, releaseDate: null }]);
    render(<StorePage />);

    expect(await screen.findByRole('button', { name: 'store.install' })).toBeInTheDocument();
  });

  it('ignores a launch day it cannot read rather than hiding the app behind it', async () => {
    fetchStoreApps.mockResolvedValue([{ ...app, releaseDate: 'not-a-date' }]);
    render(<StorePage />);

    expect(await screen.findByRole('button', { name: 'store.install' })).toBeInTheDocument();
  });
});

describe('StorePage language', () => {
  it('asks the catalog for listing copy in the UI language, on the storefront and on an app page', async () => {
    i18n.language = 'it';
    try {
      const { rerender } = render(<StorePage tab={app.id} onTabChange={vi.fn()} />);
      await screen.findByText('store.spec.widget');
      expect(fetchStoreApps).toHaveBeenCalledWith({ locale: 'it' });
      expect(fetchStoreApp).toHaveBeenCalledWith(app.id, { locale: 'it' });
      // A language switch asks again, in the new language.
      i18n.language = 'de';
      rerender(<StorePage tab={app.id} onTabChange={vi.fn()} />);
      await waitFor(() => expect(fetchStoreApp).toHaveBeenLastCalledWith(app.id, { locale: 'de' }));
      expect(fetchStoreApps).toHaveBeenLastCalledWith({ locale: 'de' });
    } finally {
      i18n.language = 'en';
    }
  });
});

describe('StorePage permissions', () => {
  it('lists each permission the version requests under its heading, leaving out app data and audio', async () => {
    fetchStoreApp.mockResolvedValue({
      ...detail,
      latest: {
        ...version,
        capabilities: { dispatch: ['lighting.setMode'], 'net.fetch': ['api.example.com'], appData: true, audio: true },
      },
    });
    render(<StorePage tab={app.id} onTabChange={vi.fn()} />);

    const section = (await screen.findByText('store.section.permissions')).closest('section')!;
    const items = within(section).getAllByRole('listitem').map(li => li.textContent);
    expect(items).toEqual(['store.consent.cap.lighting.setMode', 'store.consent.cap.netFetch host=api.example.com']);
  });

  it('shows no Permissions section for an app that requests none', async () => {
    fetchStoreApp.mockResolvedValue({ ...detail, latest: { ...version, capabilities: { appData: true, audio: true } } });
    render(<StorePage tab={app.id} onTabChange={vi.fn()} />);

    expect(await screen.findByText('store.section.description')).toBeInTheDocument();
    expect(screen.queryByText('store.section.permissions')).not.toBeInTheDocument();
  });

  it('shows no Permissions section when the catalog omits capabilities', async () => {
    render(<StorePage tab={app.id} onTabChange={vi.fn()} />);

    expect(await screen.findByText('store.section.description')).toBeInTheDocument();
    expect(screen.queryByText('store.section.permissions')).not.toBeInTheDocument();
  });
});

describe('StorePage release notes', () => {
  it('shows what is new in the version on offer, its bullets as a list and other lines as text', async () => {
    fetchStoreApp.mockResolvedValue({
      ...detail,
      latest: { ...version, version: '2.5.0', notes: 'Pearls are here.\n\n- A pearl shop\n- Hide and seek' },
    });
    render(<StorePage tab={app.id} onTabChange={vi.fn()} />);

    const section = (await screen.findByText('store.section.whatsNew version=2.5.0')).closest('section')!;
    expect(within(section).getByText('Pearls are here.')).toBeInTheDocument();
    expect(within(section).getAllByRole('listitem').map(li => li.textContent)).toEqual(['A pearl shop', 'Hide and seek']);
  });

  it('shows no such section when the release says nothing', async () => {
    fetchStoreApp.mockResolvedValue({ ...detail, latest: { ...version, notes: '  \n' } });
    render(<StorePage tab={app.id} onTabChange={vi.fn()} />);

    expect(await screen.findByText('store.section.description')).toBeInTheDocument();
    expect(screen.queryByText(/store\.section\.whatsNew/)).not.toBeInTheDocument();
  });
});

describe('StorePage local preview', () => {
  const preview: StoreApp = { ...app, localPreview: true, latest: { ...version, sha256: '' } };

  beforeEach(() => {
    fetchStoreApps.mockResolvedValue([preview]);
    fetchStoreApp.mockResolvedValue({ ...detail, ...preview });
  });

  it('chips the card and offers no install', async () => {
    render(<StorePage />);

    expect(await screen.findByText('store.localPreview')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'store.install' })).not.toBeInTheDocument();
  });

  it('chips the app page and shows a sideloaded copy as Installed, never Update', async () => {
    installed.push({ id: app.id, version: '0.0.1', iconUrl: null });
    render(<StorePage tab={app.id} onTabChange={vi.fn()} />);

    expect(await screen.findByText('store.localPreview')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'store.installed' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'store.update' })).not.toBeInTheDocument();
  });
});

describe('notesBlocks', () => {
  it('groups bullet runs into lists and other runs into paragraphs, a blank line ending each', () => {
    expect(notesBlocks('Intro\nmore\n\n- a\n* b\n\u2022 c\n\nOutro')).toEqual([
      { list: false, text: 'Intro\nmore' },
      { list: true, items: ['a', 'b', 'c'] },
      { list: false, text: 'Outro' },
    ]);
    expect(notesBlocks('')).toEqual([]);
    expect(notesBlocks('-not a bullet')).toEqual([{ list: false, text: '-not a bullet' }]);
  });
});
