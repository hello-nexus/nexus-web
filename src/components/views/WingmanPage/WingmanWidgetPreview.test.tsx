import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const registry = vi.hoisted(() => ({ listing: undefined as { version: string; capabilities: Record<string, string[]> } | undefined, subs: new Set<() => void>() }));
vi.mock('../../../widgets/marketplaceRegistry', () => ({
  getMarketplaceListing: () => registry.listing,
  subscribeMarketplaceRegistry: (fn: () => void) => { registry.subs.add(fn); return () => registry.subs.delete(fn); },
  typeForMarketplace: (id: string) => `app:${id}`,
}));
vi.mock('../../../hooks/useUiSettings', () => ({ useUiSettings: () => ({ settings: { accentColor: '' } }) }));
vi.mock('../../../panel/theme/panelTheme', () => ({ buildEmbeddedPanelThemeVars: () => ({}), useDocumentResolvedThemeMode: () => 'dark' }));
vi.mock('../../../panel/dnd/PanelDragCells', () => ({
  PanelCatalogCell: ({ widget, detached }: { widget: { type: string; size: string }; detached?: boolean }) => <div data-testid="live">{`${widget.id} ${widget.type} ${widget.size} detached=${detached}`}</div>,
}));

import { WingmanWidgetPreview } from './WingmanWidgetPreview';

const observers: { cb: (e: { isIntersecting: boolean }[]) => void }[] = [];

beforeEach(() => {
  registry.listing = { version: '1.0.0', capabilities: {} };
  registry.subs.clear();
  observers.length = 0;
  vi.stubGlobal('IntersectionObserver', class {
    constructor(cb: (e: { isIntersecting: boolean }[]) => void) { observers.push({ cb }); }
    observe() {}
    disconnect() {}
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('WingmanWidgetPreview', () => {
  it('runs the live widget only while its card is on screen', () => {
    render(<WingmanWidgetPreview appId="local.wingman.cpu" size="2x2" label="CPU" />);
    expect(screen.queryByTestId('live')).toBeNull();
    act(() => observers[0].cb([{ isIntersecting: true }]));
    expect(screen.getByTestId('live')).toHaveTextContent('app:local.wingman.cpu 2x2 detached=true');
    act(() => observers[0].cb([{ isIntersecting: false }]));
    expect(screen.queryByTestId('live')).toBeNull();
  });

  it('draws once the registry lists a widget that was created after the tab opened', () => {
    registry.listing = undefined;
    render(<WingmanWidgetPreview appId="local.wingman.cpu" size="2x2" label="CPU" />);
    act(() => observers[0].cb([{ isIntersecting: true }]));
    expect(screen.queryByTestId('live')).toBeNull();
    registry.listing = { version: '1.0.0', capabilities: {} };
    act(() => registry.subs.forEach(fn => fn()));
    expect(screen.getByTestId('live')).toBeInTheDocument();
  });

  it('restarts only through a new worker identity when the listing grants change, so approval reloads the widget', () => {
    render(<WingmanWidgetPreview appId="local.wingman.cpu" size="2x2" label="CPU" />);
    act(() => observers[0].cb([{ isIntersecting: true }]));
    const before = screen.getByTestId('live').textContent;
    registry.listing = { version: '1.0.0', capabilities: { 'net.fetch': ['api.open-meteo.com'] } };
    act(() => registry.subs.forEach(fn => fn()));
    expect(screen.getByTestId('live').textContent).not.toBe(before);
    expect(screen.getByTestId('live')).toHaveTextContent('preview:local.wingman.cpu:api.open-meteo.com,|');
  });
});
