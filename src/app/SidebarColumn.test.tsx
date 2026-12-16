import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComponentProps } from 'react';

const h = vi.hoisted(() => ({
  sidebarProps: null as null | { onArrange: (pinned: string[]) => void; recentItems: { key: string }[]; moreItems: { key: string }[] },
  update: vi.fn(),
  pinned: [] as string[],
  recentsStore: [] as string[],
  saveRecents: vi.fn(),
  wingman: { show: false, working: false, badge: 0, badgeTracked: true },
}));
vi.mock('./useWingmanFooter', () => ({ WINGMAN_APP_KEY: 'wingman', useWingmanFooter: () => h.wingman }));

vi.mock('../lib/i18n', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
vi.mock('../components/common/Sidebar/Sidebar', () => ({
  Sidebar: (props: NonNullable<typeof h.sidebarProps>) => { h.sidebarProps = props; return null; },
}));
vi.mock('../hooks/useUiSettings', () => ({
  useUiSettings: () => ({
    settings: {
      pinnedSidebarApps: h.pinned,
      sidebarAppOrder: [],
      featureMonitoringEnabled: true,
      featureLightingEnabled: true,
      featureCoolingEnabled: true,
      featureDiagnosticsEnabled: true,
    },
    update: h.update,
  }),
}));
vi.mock('../hooks/useSessionRecents', async () => {
  const { useState } = await import('react');
  return {
    useSessionRecents: () => {
      const [recents, setState] = useState<string[]>(h.recentsStore);
      return { recents, loaded: true, setRecents: (next: string[]) => { h.saveRecents(next); setState(next); } };
    },
  };
});
vi.mock('./sidebarApps', async () => {
  const actual = await vi.importActual<typeof import('./sidebarApps')>('./sidebarApps');
  return {
    ...actual,
    getSidebarAppMeta: (key: string) => ({ i18nKey: key, icon: null }),
    isPinnableAppKey: (key: string) => key !== 'dashboard',
    listSidebarAppKeys: () => ['monitoring', 'lighting', 'cooling', 'frames', 'clock', 'wingman'],
    sanitizePinnedTail: (keys: string[]) => keys,
  };
});
vi.mock('./sidebar', () => ({ SidebarBrand: () => null }));
vi.mock('./PairPhoneButton', () => ({
  PairPhoneButton: ({ active, onClick }: { active?: boolean; onClick: () => void }) => (
    <button type="button" data-testid="pair-row" aria-current={active ? 'page' : undefined} onClick={onClick} />
  ),
}));
vi.mock('./SidebarContextMenu', () => ({ SidebarContextMenu: () => null }));
vi.mock('./SidebarDevicesSection', () => ({ SidebarDevicesSection: () => null }));
vi.mock('./CrossZoneDrag', () => ({ useCrossZoneDrag: () => ({ draggingPinnableType: null, dropHandlerRef: { current: null } }) }));
vi.mock('../widgets/marketplaceRegistry', () => ({
  isMarketplaceRegistryStale: () => false,
  loadMarketplaceApps: vi.fn(),
  subscribeMarketplaceRegistry: () => () => {},
}));
vi.mock('./sidebarArrival', () => ({ subscribeSidebarArrival: () => () => {} }));

import { SidebarColumn } from './SidebarColumn';
import { resetSettledForTest } from './sidebarSettled';

function props(active: string): ComponentProps<typeof SidebarColumn> {
  return {
    compact: false, online: true, serviceState: { cooling: null, lighting: null, panel: null },
    serviceNavActive: active, onServiceNavChange: vi.fn(), portalNav: [], portalNavActive: '',
    onPortalNavChange: vi.fn(), remoteControlEnabled: false, phoneSubscribers: 0,
    activeDeviceKey: '', onDeviceSelect: vi.fn(), onDevicesHeaderClick: vi.fn(), devicesHeaderActive: false,
    onOpenFirmware: vi.fn(),
  } as ComponentProps<typeof SidebarColumn>;
}

const keys = (items: { key: string }[]) => items.map(i => i.key);

describe('SidebarColumn footer', () => {
  it.each([false, true])('renders the footer as the last child of the column (compact=%s)', compact => {
    const { container } = render(<SidebarColumn {...props('monitoring')} compact={compact} />);
    const column = container.firstElementChild as HTMLElement;
    const footer = column.lastElementChild as HTMLElement;
    expect(footer.className).toContain('sidebarFooter');
    expect(column.className).toContain(compact ? 'sidebarCompact' : 'sidebarColumn');
  });
});

describe('SidebarColumn Pair remote row', () => {
  beforeEach(() => { h.recentsStore = []; resetSettledForTest(); });

  it('navigates to the Pair remote page on click', () => {
    const p = props('monitoring');
    render(<SidebarColumn {...p} />);
    fireEvent.click(screen.getByTestId('pair-row'));
    expect(p.onServiceNavChange).toHaveBeenCalledWith('pair-remote');
  });

  it('is active on the page and inactive elsewhere', () => {
    const view = render(<SidebarColumn {...props('pair-remote')} />);
    expect(screen.getByTestId('pair-row')).toHaveAttribute('aria-current', 'page');
    view.rerender(<SidebarColumn {...props('monitoring')} />);
    expect(screen.getByTestId('pair-row')).not.toHaveAttribute('aria-current');
  });
});

describe('SidebarColumn arrange', () => {
  beforeEach(() => {
    h.pinned = ['monitoring', 'lighting', 'cooling'];
    h.recentsStore = ['frames'];
    h.update.mockReset();
    h.saveRecents.mockReset();
    resetSettledForTest();
  });

  it('pinning the recent row strips it from the stored recents', () => {
    render(<SidebarColumn {...props('monitoring')} />);
    act(() => h.sidebarProps!.onArrange(['monitoring', 'frames', 'lighting', 'cooling']));
    expect(h.update).toHaveBeenCalledWith({ pinnedSidebarApps: ['monitoring', 'frames', 'lighting', 'cooling'] });
    expect(h.saveRecents).toHaveBeenLastCalledWith([]);
  });

  it('unpinning a row makes it the recent row and sends the old recent to More', () => {
    render(<SidebarColumn {...props('monitoring')} />);
    act(() => h.sidebarProps!.onArrange(['monitoring', 'lighting']));
    expect(h.update).toHaveBeenCalledWith({ pinnedSidebarApps: ['monitoring', 'lighting'] });
    expect(h.saveRecents).toHaveBeenLastCalledWith(['cooling']);
  });

  it('with no recent row, unpinning a row makes it the recent row', () => {
    h.recentsStore = [];
    render(<SidebarColumn {...props('monitoring')} />);
    act(() => h.sidebarProps!.onArrange(['monitoring', 'lighting']));
    expect(h.update).toHaveBeenCalledWith({ pinnedSidebarApps: ['monitoring', 'lighting'] });
    expect(h.saveRecents).toHaveBeenLastCalledWith(['cooling']);
  });

  it('a pure reorder leaves the recents alone', () => {
    render(<SidebarColumn {...props('monitoring')} />);
    act(() => h.sidebarProps!.onArrange(['lighting', 'monitoring', 'cooling']));
    expect(h.saveRecents).not.toHaveBeenCalled();
  });

  it('unpinning while an unpinned page is open keeps the unpinned row as the recent row', () => {
    h.recentsStore = [];
    const view = render(<SidebarColumn {...props('frames')} />);
    expect(keys(h.sidebarProps!.recentItems)).toEqual(['frames']);
    act(() => h.sidebarProps!.onArrange(['monitoring', 'lighting']));
    h.pinned = ['monitoring', 'lighting'];
    view.rerender(<SidebarColumn {...props('frames')} />);
    expect(keys(h.sidebarProps!.recentItems)).toEqual(['cooling']);
    expect(keys(h.sidebarProps!.moreItems)).toContain('frames');
    expect(h.saveRecents).toHaveBeenLastCalledWith(['cooling']);
  });

  it('navigating to another unpinned app replaces the recent row afterwards', () => {
    h.recentsStore = [];
    const view = render(<SidebarColumn {...props('frames')} />);
    view.rerender(<SidebarColumn {...props('clock')} />);
    expect(keys(h.sidebarProps!.recentItems)).toEqual(['clock']);
  });

  it('a remount on the same page (Focus mode toggle) keeps the dragged-out row as the recent row', () => {
    h.recentsStore = [];
    const first = render(<SidebarColumn {...props('frames')} />);
    act(() => h.sidebarProps!.onArrange(['monitoring', 'lighting']));
    h.pinned = ['monitoring', 'lighting'];
    h.recentsStore = ['cooling'];
    first.unmount();
    render(<SidebarColumn {...props('frames')} />);
    expect(keys(h.sidebarProps!.recentItems)).toEqual(['cooling']);
    expect(h.saveRecents).toHaveBeenLastCalledWith(['cooling']);
  });

  it('a remount after the session recents were cleared shows and saves the open page again', () => {
    h.recentsStore = [];
    const first = render(<SidebarColumn {...props('frames')} />);
    expect(h.saveRecents).toHaveBeenLastCalledWith(['frames']);
    first.unmount();
    h.saveRecents.mockReset();
    h.recentsStore = [];
    render(<SidebarColumn {...props('frames')} />);
    expect(keys(h.sidebarProps!.recentItems)).toEqual(['frames']);
    expect(h.saveRecents).toHaveBeenLastCalledWith(['frames']);
  });

  it('pinning the dragged-out row again re-adds the open unpinned page as the recent row', () => {
    h.recentsStore = [];
    const view = render(<SidebarColumn {...props('frames')} />);
    act(() => h.sidebarProps!.onArrange(['monitoring', 'lighting']));
    h.pinned = ['monitoring', 'lighting'];
    view.rerender(<SidebarColumn {...props('frames')} />);
    expect(keys(h.sidebarProps!.recentItems)).toEqual(['cooling']);
    act(() => h.sidebarProps!.onArrange(['monitoring', 'lighting', 'cooling']));
    h.pinned = ['monitoring', 'lighting', 'cooling'];
    view.rerender(<SidebarColumn {...props('frames')} />);
    expect(keys(h.sidebarProps!.recentItems)).toEqual(['frames']);
    expect(h.saveRecents).toHaveBeenLastCalledWith(['frames']);
  });
});

describe('SidebarColumn Wingman placement', () => {
  beforeEach(() => {
    h.pinned = ['monitoring', 'wingman'];
    h.recentsStore = ['wingman'];
    h.wingman = { show: false, working: false, badge: 0, badgeTracked: true };
    h.update.mockReset();
    h.saveRecents.mockReset();
    resetSettledForTest();
  });

  const everywhere = () => [...keys(h.sidebarProps!.recentItems), ...keys(h.sidebarProps!.moreItems)];

  it('without Pro, Wingman is still the footer row and is in no menu list', () => {
    // No Pro: the hook still shows the row, with no badge and not working.
    h.wingman = { show: true, working: false, badge: 0, badgeTracked: false };
    render(<SidebarColumn {...props('monitoring')} />);
    expect(everywhere()).not.toContain('wingman');
    expect(h.sidebarProps).toMatchObject({ items: [{ key: 'monitoring' }] });
    expect(screen.getAllByRole('button', { name: /^wingman\.title/ })).toHaveLength(1);
  });

  it('in a build with no Wingman page there is no footer row', () => {
    h.pinned = ['monitoring'];
    h.recentsStore = [];
    render(<SidebarColumn {...props('monitoring')} />);
    expect(screen.queryByRole('button', { name: /^wingman\.title/ })).toBeNull();
  });

  it('with Pro, Wingman is one footer row and leaves the pinned list, the recent row and More', () => {
    h.wingman = { show: true, working: false, badge: 3, badgeTracked: true };
    render(<SidebarColumn {...props('monitoring')} />);
    expect(everywhere()).not.toContain('wingman');
    expect(h.sidebarProps).toMatchObject({ items: [{ key: 'monitoring' }] });
    expect(screen.getAllByRole('button', { name: /^wingman\.title/ })).toHaveLength(1);
  });

  it('opening Wingman from the footer does not make it the recent row or pin it', () => {
    h.wingman = { show: true, working: false, badge: 0, badgeTracked: true };
    h.recentsStore = [];
    render(<SidebarColumn {...props('wingman')} />);
    expect(everywhere()).not.toContain('wingman');
    expect(h.saveRecents).not.toHaveBeenCalled();
  });

  it('the footer row opens Wingman, is current on the Wingman view, and names its findings', () => {
    h.wingman = { show: true, working: false, badge: 3, badgeTracked: true };
    const p = props('monitoring');
    const view = render(<SidebarColumn {...p} />);
    const row = screen.getByRole('button', { name: 'wingman.title, sidebar.wingman.newFindings' });
    expect(row).not.toHaveAttribute('aria-current');
    expect(row).toHaveTextContent('3');
    fireEvent.click(row);
    expect(p.onServiceNavChange).toHaveBeenCalledWith('wingman');
    view.rerender(<SidebarColumn {...props('wingman')} />);
    expect(screen.getByRole('button', { name: /^wingman\.title/ })).toHaveAttribute('aria-current', 'page');
  });

  it('names the badge with the plain wording on a service that does not track what was seen', () => {
    h.wingman = { show: true, working: false, badge: 3, badgeTracked: false };
    render(<SidebarColumn {...props('monitoring')} />);
    expect(screen.getByRole('button', { name: 'wingman.title, sidebar.wingman.newFindingsPlain' })).toBeInTheDocument();
  });

  it('shows no badge at zero and no spinner when idle', () => {
    h.wingman = { show: true, working: false, badge: 0, badgeTracked: true };
    render(<SidebarColumn {...props('monitoring')} />);
    const row = screen.getByRole('button', { name: 'wingman.title' });
    expect(row).toHaveTextContent(/^wingman\.title$/);
  });

  it('shows a spinner on the right only while Wingman is working, and names it', () => {
    h.wingman = { show: true, working: true, badge: 0, badgeTracked: true };
    render(<SidebarColumn {...props('monitoring')} />);
    const row = screen.getByRole('button', { name: 'wingman.title, common.loading' });
    expect(row.querySelector('svg[role="img"]')).not.toBeNull();
  });

  it('on the compact rail the row is icon-only (a dot, no count) but keeps its name', () => {
    h.wingman = { show: true, working: false, badge: 3, badgeTracked: true };
    render(<SidebarColumn {...props('monitoring')} compact />);
    const row = screen.getByRole('button', { name: /^wingman\.title/ });
    expect(row).not.toHaveTextContent('wingman.title');
    expect(row).toHaveAccessibleName('wingman.title, sidebar.wingman.newFindings');
  });
});
