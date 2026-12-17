import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PanelWidgetCatalog } from './PanelWidgetCatalog';
import type { PanelSurface } from '../types';

vi.mock('../../lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

// Curation only applies on beta/prod; DEV_TOOLS builds show everything. Pin the
// curated (non-dev) path so the delist assertions below are meaningful.
vi.mock('../../lib/devTools', () => ({ DEV_TOOLS: false }));

// Extra catalog entries a test adds, such as an SDK app.
const reg = vi.hoisted(() => ({ extra: [] as [string, { meta: { i18nKey: string; sizes: string[]; touch: boolean } }][] }));

const recent = vi.hoisted(() => ({ list: [] as string[], record: vi.fn() }));
vi.mock('../../hooks/useUiSettings', () => ({
  useRecentWidgets: () => ({ recents: recent.list, record: recent.record }),
}));

interface MockMeta {
  i18nKey: string;
  sizes: string[];
  touch: boolean;
  listed?: boolean;
  pickerSize?: string;
}

vi.mock('../widgets/registry', () => {
  const REGISTRY: Record<string, { meta: MockMeta }> = {
    clock: {
      meta: {
        i18nKey: 'panel.widget.clock',
        sizes: ['2x2'],
        touch: false,
      },
    },
    lighting: {
      meta: {
        i18nKey: 'panel.widget.lighting',
        sizes: ['4x4'],
        touch: true,
      },
    },
    media: {
      meta: {
        i18nKey: 'panel.widget.media',
        sizes: ['2x2', '4x2'],
        touch: false,
      },
    },
    mixer: {
      meta: {
        i18nKey: 'panel.widget.mixer',
        sizes: ['2x2', '4x2', '4x4'],
        touch: true,
        pickerSize: '4x4',
      },
    },
    discord: {
      meta: {
        i18nKey: 'panel.widget.discord',
        sizes: ['4x4'],
        touch: true,
        listed: false,
      },
    },
  };
  return {
    APP_REGISTRY: REGISTRY,
    // Mirror getCatalogEntries (built-in + marketplace). Tests don't register
    // marketplace widgets, so that list stays empty.
    getCatalogEntries: () => [...Object.entries(REGISTRY), ...reg.extra],
    sizesForSurface: (meta: MockMeta) => meta.sizes,
    pickerSizeFor: (meta: MockMeta) => meta.pickerSize ?? (meta.sizes.includes('4x2') ? '4x2' : meta.sizes[0]),
    appAvailableForSurface: (meta: MockMeta, surface: PanelSurface) => {
      // Runtime rule: touch-required widgets hidden on the no-touch q60.
      if (meta.touch && surface === 'q60') return false;
      return true;
    },
  };
});

// The catalog refreshes the marketplace registry on mount; with no service in
// the test environment, stub the registry helpers to no-ops.
vi.mock('../../widgets/marketplaceRegistry', () => ({
  isMarketplaceRegistryStale: () => false,
  loadMarketplaceApps: () => Promise.resolve(),
  subscribeMarketplaceRegistry: () => () => {},
  isMarketplaceType: (type: string) => type.startsWith('app:'),
  marketplaceIdFromType: (type: string) =>
    type.startsWith('app:') ? type.slice('app:'.length) : null,
  isMarketplaceIdEnabled: () => true,
  getMarketplaceListing: (id: string) =>
    id === 'local.wingman.old' ? { source: 'wingman', samplePreview: false }
      : id === 'local.wingman.fresh' ? { source: 'wingman', samplePreview: true }
      : undefined,
}));

// Stands in for the real cell's disabled rendering (a div with aria-disabled
// and no handlers) with a native disabled button: same "cannot be activated"
// contract, so these tests cover the catalog's gating rather than the cell's.
vi.mock('../dnd/PanelDragCells', () => ({
  PanelCatalogCell: ({
    widget,
    label,
    disabled,
    disabledHint,
    onClick,
    addedStage,
    onEditAdded,
    onPointerLeave,
    previewScope,
    notes,
    onRename,
    renameAriaLabel,
    onDelete,
    deleteAriaLabel,
  }: {
    widget: { size: string };
    previewScope?: { attrs: Record<string, string> };
    label: string;
    disabled?: boolean;
    disabledHint?: string;
    onClick: () => void;
    addedStage?: 'added' | 'edit' | null;
    onEditAdded?: () => void;
    onPointerLeave?: () => void;
    notes?: readonly string[];
    onRename?: () => void;
    renameAriaLabel?: string;
    onDelete?: () => void;
    deleteAriaLabel?: string;
  }) => (
    <div data-testid={`tile-${label}`}>
      <button
        type="button"
        data-size={widget.size}
        data-hint={disabledHint}
        data-scope-skin={previewScope?.attrs['data-panel-skin']}
        disabled={disabled}
        // Mirrors the real cell: while the overlay is up the card edits (or does
        // nothing) instead of adding again, and leaving it clears the overlay.
        onClick={() => {
          if (addedStage) {
            if (addedStage === 'edit') onEditAdded?.();
            return;
          }
          onClick();
        }}
        onPointerLeave={onPointerLeave}
      >
        {label}
        {notes?.map(note => <span key={note} data-testid="badge">{note}</span>)}
        {addedStage && <span data-testid={`added-${label}`}>{addedStage}</span>}
      </button>
      {onRename && <button type="button" aria-label={renameAriaLabel ?? 'rename'} onClick={onRename} />}
      {onDelete && <button type="button" aria-label={deleteAriaLabel ?? 'delete'} onClick={onDelete} />}
    </div>
  ),
}));

describe('PanelWidgetCatalog', () => {
  beforeEach(() => {
    localStorage.clear();
    recent.list = [];
    recent.record.mockClear();
    reg.extra = [];
  });

  it('keeps the add-widget search input unfocused when the sheet opens', () => {
    render(<PanelWidgetCatalog surface="phone" onAdd={vi.fn()} />);

    const search = screen.getByRole('textbox', { name: 'panel.add.searchPlaceholder' });

    expect(search).toBeInTheDocument();
    expect(search).not.toHaveFocus();
  });

  describe('skin attributes outside a panel skin scope', () => {
    it('hand the skin to each preview and keep the catalog chrome unskinned', () => {
      const { container } = render(
        <PanelWidgetCatalog surface="desktop" themeMode="dark" skinAttrs={{ 'data-panel-skin': 'lcd' }} onAdd={vi.fn()} />,
      );

      const root = container.firstElementChild as HTMLElement;
      expect(root).not.toHaveAttribute('data-panel-skin');
      const cards = screen.getAllByRole('button').filter(b => b.hasAttribute('data-scope-skin'));
      expect(cards.length).toBeGreaterThan(0);
      for (const card of cards) expect(card).toHaveAttribute('data-scope-skin', 'lcd');
    });
  });

  describe('keyboard input on a hosted display', () => {
    afterEach(() => vi.unstubAllGlobals());
    const host = () => vi.stubGlobal('chrome', { webview: { postMessage: () => {} } });

    it('shows a typable, focused search on a monitor panel under a kiosk host', () => {
      host();
      render(<PanelWidgetCatalog surface="monitor" onAdd={vi.fn()} />);
      const search = screen.getByRole('textbox', { name: 'panel.add.searchPlaceholder' });
      expect(search).toHaveFocus();
      fireEvent.change(search, { target: { value: 'clo' } });
      expect(screen.getByText('panel.widget.clock')).toBeInTheDocument();
      expect(screen.queryByText('panel.widget.media')).toBeNull();
    });

    it('keeps the y70 searchless even under a kiosk host', () => {
      host();
      render(<PanelWidgetCatalog surface="y70" onAdd={vi.fn()} />);
      expect(screen.queryByRole('textbox', { name: 'panel.add.searchPlaceholder' })).toBeNull();
    });

    it('keeps the search hidden on a monitor with no host', () => {
      render(<PanelWidgetCatalog surface="monitor" onAdd={vi.fn()} />);
      expect(screen.queryByRole('textbox', { name: 'panel.add.searchPlaceholder' })).toBeNull();
    });
  });

  it('hides touch-only widgets on the q60 surface', () => {
    render(<PanelWidgetCatalog surface="q60" onAdd={vi.fn()} />);

    expect(screen.getByRole('button', { name: 'panel.widget.clock' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'panel.widget.media' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'panel.widget.lighting' })).toBeNull();
  });

  it('shows touch-only widgets on touch surfaces', () => {
    render(<PanelWidgetCatalog surface="y70" onAdd={vi.fn()} />);

    expect(screen.getByRole('button', { name: 'panel.widget.lighting' })).toBeInTheDocument();
  });

  it('omits delisted widgets (meta.listed === false) on beta/prod builds', () => {
    render(<PanelWidgetCatalog surface="y70" onAdd={vi.fn()} />);

    expect(screen.getByRole('button', { name: 'panel.widget.clock' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'panel.widget.discord' })).toBeNull();
  });

  it('previews widgets at 2x2 by default when they support it', () => {
    render(<PanelWidgetCatalog surface="desktop" onAdd={vi.fn()} />);

    expect(screen.getByRole('button', { name: 'panel.widget.media' })).toHaveAttribute('data-size', '2x2');
    expect(screen.getByRole('button', { name: 'panel.widget.lighting' })).toHaveAttribute('data-size', '4x4');
  });

  it('adds the mixer at its own 4x4 whatever the browse size', () => {
    render(<PanelWidgetCatalog surface="y70" onAdd={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'panel.widget.mixer' })).toHaveAttribute('data-size', '4x4');

    fireEvent.click(screen.getByRole('radio', { name: '4x2' }));
    expect(screen.getByRole('button', { name: 'panel.widget.mixer' })).toHaveAttribute('data-size', '4x4');
  });

  it('renders the size chips as icon buttons with a hover tooltip', () => {
    render(<PanelWidgetCatalog surface="desktop" onAdd={vi.fn()} />);

    const chip = screen.getByRole('radio', { name: '4x2' });
    expect(chip.querySelector('svg')).not.toBeNull();
    // Focus opens the shared HoverTooltip immediately (no rest delay).
    fireEvent.focus(chip);
    expect(screen.getByRole('tooltip')).toHaveTextContent('panel.add.preferSize');
  });

  describe('a Wingman widget with no sample data', () => {
    const wingmanEntries = () => {
      reg.extra = [
        ['app:local.wingman.old', { meta: { i18nKey: 'Old one', sizes: ['2x2'], touch: false } }],
        ['app:local.wingman.fresh', { meta: { i18nKey: 'Fresh one', sizes: ['2x2'], touch: false } }],
      ];
    };

    it('says so on its own tile only, and draws no edit control', () => {
      wingmanEntries();
      render(<PanelWidgetCatalog surface="desktop" onAdd={vi.fn()} />);
      expect(screen.getAllByTestId('badge').map(b => b.textContent)).toEqual(['panel.add.noPreview']);
      expect(screen.getAllByRole('button').every(b => b.hasAttribute('data-size'))).toBe(true);
    });
  });

  describe('Recently added', () => {
    const heading = () => screen.queryByRole('heading', { name: 'panel.add.recent' });
    const recentTiles = () => within(screen.getByRole('region', { name: 'panel.add.recent' })).getAllByRole('button').map(b => b.textContent);

    it('is hidden while nothing was added', () => {
      render(<PanelWidgetCatalog surface="desktop" onAdd={vi.fn()} />);
      expect(heading()).toBeNull();
    });

    it('sits above the full list with the last adds, most recent first', () => {
      recent.list = ['media', 'clock'];
      render(<PanelWidgetCatalog surface="desktop" onAdd={vi.fn()} />);
      expect(recentTiles()).toEqual(['panel.widget.media', 'panel.widget.clock']);
      const region = screen.getByRole('region', { name: 'panel.add.recent' });
      const fullList = region.nextElementSibling as HTMLElement;
      expect(within(fullList).getAllByRole('button').length).toBeGreaterThan(2);
      expect(region.compareDocumentPosition(fullList) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('skips a widget that is gone, delisted, or not offered on this host', () => {
      recent.list = ['app:gone', 'discord', 'lighting', 'clock'];
      render(<PanelWidgetCatalog surface="q60" onAdd={vi.fn()} />);
      expect(recentTiles()).toEqual(['panel.widget.clock']);
    });

    it('hides the section when every remembered widget is skipped', () => {
      recent.list = ['app:gone', 'lighting'];
      render(<PanelWidgetCatalog surface="q60" onAdd={vi.fn()} />);
      expect(heading()).toBeNull();
    });

    it('is narrowed by the search like the rest of the catalog', () => {
      recent.list = ['media', 'clock'];
      render(<PanelWidgetCatalog surface="desktop" onAdd={vi.fn()} />);
      fireEvent.change(screen.getByPlaceholderText('panel.add.searchPlaceholder'), { target: { value: 'clock' } });
      expect(recentTiles()).toEqual(['panel.widget.clock']);
      fireEvent.change(screen.getByPlaceholderText('panel.add.searchPlaceholder'), { target: { value: 'zzz' } });
      expect(heading()).toBeNull();
    });

    it('records what the user adds, and only an add', () => {
      const onAdd = vi.fn();
      render(<PanelWidgetCatalog surface="desktop" onAdd={onAdd} />);
      fireEvent.click(screen.getByRole('button', { name: 'panel.widget.media' }));
      expect(onAdd).toHaveBeenCalledWith('media', '2x2');
      expect(recent.record).toHaveBeenCalledWith('media');
    });

    it('holds its list steady while the user keeps adding, and reads the new one on the next open', () => {
      recent.list = ['media', 'clock'];
      const { unmount } = render(<PanelWidgetCatalog surface="desktop" onAdd={vi.fn()} />);
      expect(recentTiles()).toEqual(['panel.widget.media', 'panel.widget.clock']);
      // The add updates the stored list at once, as the real hook does; the open catalog does not follow it.
      recent.record.mockImplementation((type: string) => { recent.list = [type, ...recent.list.filter(x => x !== type)].slice(0, 4); });
      fireEvent.click(screen.getByRole('button', { name: 'panel.widget.lighting' }));
      fireEvent.click(screen.getByRole('button', { name: 'panel.widget.mixer' }));
      expect(recent.list).toEqual(['mixer', 'lighting', 'media', 'clock']);
      expect(recentTiles()).toEqual(['panel.widget.media', 'panel.widget.clock']);
      unmount();
      render(<PanelWidgetCatalog surface="desktop" onAdd={vi.fn()} />);
      expect(recentTiles()).toEqual(['panel.widget.mixer', 'panel.widget.lighting', 'panel.widget.media', 'panel.widget.clock']);
    });

    it('does not appear in a collection or a single-widget playlist, and records nothing there', () => {
      recent.list = ['media'];
      const { unmount } = render(<PanelWidgetCatalog surface="desktop" onAdd={vi.fn()} collection={{ items: [{ type: 'clock', name: 'Clock' }], emptyLabel: '', onCreate: vi.fn(), createLabel: 'new' }} />);
      expect(heading()).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'panel.widget.clock' }));
      expect(recent.record).not.toHaveBeenCalled();
      unmount();
      render(<PanelWidgetCatalog surface="q60" onAdd={vi.fn()} playlist={{ order: ['clock'], enabled: [], onChange: vi.fn() }} />);
      expect(heading()).toBeNull();
    });

    it.each([
      ['the desktop add sheet', 'desktop', 'desktop-modal'],
      ['a device page panel', 'monitor', 'desktop-modal'],
      ['the phone panel sheet', 'phone', 'panel-sheet'],
      ['a panel sheet on an LCD', 'lcd-square', 'panel-sheet'],
    ] as const)('shows in %s', (_name, surface, variant) => {
      recent.list = ['clock'];
      render(<PanelWidgetCatalog surface={surface} variant={variant} onAdd={vi.fn()} />);
      expect(recentTiles()).toEqual(['panel.widget.clock']);
    });
  });

  describe('as a collection of chosen widgets', () => {
    const item = (type: string, name: string, badge?: string) => ({ type, name, badge });
    const collection = (over: Partial<NonNullable<React.ComponentProps<typeof PanelWidgetCatalog>['collection']>> = {}) => ({
      items: [item('media', 'Media'), item('clock', 'Clock')],
      emptyLabel: 'nothing yet',
      onCreate: vi.fn(),
      createLabel: 'new',
      selection: <div data-testid="selection" />,
      ...over,
    });
    const tiles = () => screen.getAllByRole('button').filter(b => b.hasAttribute('data-size'));

    it('lists only the chosen widgets in the given order, at 2x2 whatever size was saved', () => {
      localStorage.setItem('nexus.catalog.preferredSize', JSON.stringify('4x2'));
      render(<PanelWidgetCatalog surface="desktop" onAdd={vi.fn()} collection={collection()} />);
      expect(tiles().map(b => b.textContent)).toEqual(['panel.widget.media', 'panel.widget.clock']);
      expect(tiles().map(b => b.getAttribute('data-size'))).toEqual(['2x2', '2x2']);
    });

    it('keeps the given order even when a later widget is smaller', () => {
      render(<PanelWidgetCatalog surface="desktop" onAdd={vi.fn()} collection={collection({ items: [item('lighting', 'L'), item('clock', 'C'), item('media', 'M')] })} />);
      expect(tiles().map(b => b.textContent)).toEqual(['panel.widget.lighting', 'panel.widget.clock', 'panel.widget.media']);
    });

    it('still shows, and lets the user pick, a widget the registry does not list', () => {
      const onAdd = vi.fn();
      render(<PanelWidgetCatalog surface="desktop" onAdd={onAdd} collection={collection({ items: [item('app:gone', 'Gone'), item('clock', 'Clock')] })} />);
      expect(tiles().map(b => b.textContent)).toEqual(['Gone', 'panel.widget.clock']);
      fireEvent.click(screen.getByRole('button', { name: 'Gone' }));
      expect(onAdd).toHaveBeenCalledWith('app:gone', '2x2');
      expect(screen.queryByText('nothing yet')).toBeNull();
    });

    it('shows an item note under its tile, and none where there is no note', () => {
      render(<PanelWidgetCatalog surface="desktop" onAdd={vi.fn()} collection={collection({ items: [item('media', 'Media', 'waiting'), item('clock', 'Clock')] })} />);
      expect(screen.getAllByTestId('badge').map(b => b.textContent)).toEqual(['waiting']);
    });

    it('drops the size chips, leads with a create tile, keeps the search and shows the selection slot', () => {
      const onCreate = vi.fn();
      render(<PanelWidgetCatalog surface="desktop" onAdd={vi.fn()} collection={collection({ onCreate })} />);
      expect(screen.queryByRole('radio', { name: '4x2' })).toBeNull();
      const create = screen.getByRole('button', { name: 'new' });
      expect(create.compareDocumentPosition(tiles().find(b => b !== create)!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      fireEvent.click(create);
      expect(onCreate).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('selection')).toBeInTheDocument();
      expect(screen.getByPlaceholderText('panel.add.searchPlaceholder')).toBeInTheDocument();
    });

    it('searches only its own widgets by name, and says so when it has none', () => {
      const { rerender } = render(<PanelWidgetCatalog surface="desktop" onAdd={vi.fn()} collection={collection({ items: [item('clock', 'Weather clock'), item('media', 'Player')] })} />);
      fireEvent.change(screen.getByPlaceholderText('panel.add.searchPlaceholder'), { target: { value: 'weather' } });
      expect(tiles().map(b => b.textContent)).toEqual(['panel.widget.clock']);
      rerender(<PanelWidgetCatalog surface="desktop" onAdd={vi.fn()} collection={collection({ items: [] })} />);
      fireEvent.change(screen.getByPlaceholderText('panel.add.searchPlaceholder'), { target: { value: '' } });
      expect(screen.getByText('nothing yet')).toBeInTheDocument();
    });

    it('leaves the add picker with its size chips and every widget', () => {
      render(<PanelWidgetCatalog surface="desktop" onAdd={vi.fn()} />);
      expect(screen.getByRole('radio', { name: '4x2' })).toBeInTheDocument();
      expect(screen.getByRole('radio', { name: '2x2' })).toBeInTheDocument();
      expect(screen.queryByTestId('selection')).toBeNull();
    });

    it('wires collection hover rename and delete callbacks to each tile type', () => {
      const onAdd = vi.fn();
      const onRename = vi.fn();
      const onDelete = vi.fn();
      render(
        <PanelWidgetCatalog
          surface="desktop"
          onAdd={onAdd}
          collection={collection({
            onRename,
            renameAriaLabel: 'Rename widget',
            onDelete,
            deleteAriaLabel: 'Delete widget',
          })}
        />,
      );
      const renameBtns = screen.getAllByRole('button', { name: 'Rename widget' });
      const deleteBtns = screen.getAllByRole('button', { name: 'Delete widget' });
      expect(renameBtns).toHaveLength(2);
      expect(deleteBtns).toHaveLength(2);
      fireEvent.click(renameBtns[1]);
      fireEvent.click(deleteBtns[0]);
      expect(onRename).toHaveBeenCalledWith('clock');
      expect(onDelete).toHaveBeenCalledWith('media');
      expect(onAdd).not.toHaveBeenCalled();
    });
  });

  it('switches supporting widgets to 4x2 via the size chips and persists the choice', () => {
    const onAdd = vi.fn();
    render(<PanelWidgetCatalog surface="desktop" onAdd={onAdd} />);

    fireEvent.click(screen.getByRole('radio', { name: '4x2' }));

    // Widgets without a 4x2 variant keep their own shape.
    expect(screen.getByRole('button', { name: 'panel.widget.media' })).toHaveAttribute('data-size', '4x2');
    expect(screen.getByRole('button', { name: 'panel.widget.clock' })).toHaveAttribute('data-size', '2x2');
    expect(screen.getByRole('button', { name: 'panel.widget.lighting' })).toHaveAttribute('data-size', '4x4');
    expect(localStorage.getItem('nexus.catalog.preferredSize')).toBe(JSON.stringify('4x2'));

    // Adding inserts at the browsed size.
    fireEvent.click(screen.getByRole('button', { name: 'panel.widget.media' }));
    expect(onAdd).toHaveBeenCalledWith('media', '4x2');
  });

  it('seeds the size preference from localStorage', () => {
    localStorage.setItem('nexus.catalog.preferredSize', JSON.stringify('4x2'));
    render(<PanelWidgetCatalog surface="desktop" onAdd={vi.fn()} />);

    expect(screen.getByRole('button', { name: 'panel.widget.media' })).toHaveAttribute('data-size', '4x2');
  });

  it('hides the size chips on single-widget surfaces', () => {
    render(<PanelWidgetCatalog surface="q60" onAdd={vi.fn()} />);

    expect(screen.queryByRole('group', { name: 'panel.add.sizePreference' })).toBeNull();
  });

  describe('when the target grid is out of room', () => {
    // Default desktop browse sizes from the mock registry: clock 2x2,
    // media 2x2, lighting 4x4 (no 2x2 variant, so it keeps its own shape).
    it('dims only the widgets whose size does not fit, and says why on hover', () => {
      const onAdd = vi.fn();
      render(
        <PanelWidgetCatalog surface="desktop" onAdd={onAdd} canAddSize={size => size !== '4x4'} />,
      );

      expect(screen.getByRole('button', { name: 'panel.widget.lighting' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'panel.widget.clock' })).not.toHaveAttribute('data-hint');
      expect(screen.getByRole('button', { name: 'panel.widget.clock' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'panel.widget.media' })).toBeEnabled();
      expect(screen.getByRole('status')).toBeEmptyDOMElement();
      expect(screen.getByRole('button', { name: 'panel.widget.lighting' })).toHaveAttribute('data-hint', 'panel.add.someTooLarge');

      fireEvent.click(screen.getByRole('button', { name: 'panel.widget.lighting' }));
      expect(onAdd).not.toHaveBeenCalled();
    });

    it('reports a full grid in a notice when no size fits at all', () => {
      render(<PanelWidgetCatalog surface="desktop" onAdd={vi.fn()} canAddSize={() => false} />);

      expect(screen.getByRole('status')).toHaveTextContent('panel.add.full');
      expect(screen.getByRole('button', { name: 'panel.widget.clock' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'panel.widget.media' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'panel.widget.lighting' })).toBeDisabled();
    });

    it('re-enables a widget once the browsed size fits', () => {
      render(
        <PanelWidgetCatalog surface="desktop" onAdd={vi.fn()} canAddSize={size => size === '2x2'} />,
      );

      // media browses at 2x2 by default, so it fits...
      expect(screen.getByRole('button', { name: 'panel.widget.media' })).toBeEnabled();
      // ...and stops fitting when the chips switch it to 4x2.
      fireEvent.click(screen.getByRole('radio', { name: '4x2' }));
      expect(screen.getByRole('button', { name: 'panel.widget.media' })).toBeDisabled();
    });

    it('dims nothing on surfaces that spill to a new page', () => {
      render(<PanelWidgetCatalog surface="y70" onAdd={vi.fn()} />);

      expect(screen.getByRole('button', { name: 'panel.widget.lighting' })).toBeEnabled();
    });

    it('keeps the no-matches empty state when a search excludes everything', () => {
      render(<PanelWidgetCatalog surface="desktop" onAdd={vi.fn()} canAddSize={() => false} />);

      fireEvent.change(screen.getByRole('textbox', { name: 'panel.add.searchPlaceholder' }), {
        target: { value: 'zzzz' },
      });

      expect(screen.getByText('panel.add.noMatches')).toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent('panel.add.full');
    });

    // Fullness is a property of the grid, not of the filtered view: a search
    // (or a size chip) can narrow the list to widgets that all miss while the
    // grid still has a hole. Reporting "full" there sends the user off to
    // delete a widget when changing size would have worked.
    it('does not claim the dashboard is full when only the filtered set misses', () => {
      // A 1x1/2x2 hole exists; only 4x4 misses. Search down to lighting, the
      // sole 4x4 widget, so every VISIBLE card is unaddable.
      render(
        <PanelWidgetCatalog surface="desktop" onAdd={vi.fn()} canAddSize={size => size !== '4x4'} />,
      );

      fireEvent.change(screen.getByRole('textbox', { name: 'panel.add.searchPlaceholder' }), {
        target: { value: 'lighting' },
      });

      expect(screen.getByRole('button', { name: 'panel.widget.lighting' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'panel.widget.lighting' })).toHaveAttribute('data-hint', 'panel.add.someTooLarge');
    });
  });

  // NEX-6: after an add, the desktop catalog holds a confirmation over the card
  // that was clicked - a checkmark, then a prompt that opens the placed widget.
  describe('post-add overlay', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('shows the added beat, then the edit beat, and opens the placed widget', () => {
      vi.useFakeTimers();
      const onEditWidget = vi.fn();
      render(
        <PanelWidgetCatalog
          surface="desktop"
          variant="desktop-modal"
          onAdd={() => 'w-1'}
          onEditWidget={onEditWidget}
        />,
      );

      fireEvent.click(screen.getByRole('button', { name: /panel.widget.clock/ }));
      expect(screen.getByTestId('added-panel.widget.clock')).toHaveTextContent('added');

      act(() => { vi.advanceTimersByTime(1000); });
      expect(screen.getByTestId('added-panel.widget.clock')).toHaveTextContent('edit');

      fireEvent.click(screen.getByRole('button', { name: /panel.widget.clock/ }));
      expect(onEditWidget).toHaveBeenCalledWith('w-1');
    });

    it('clears the overlay when the pointer leaves the card', () => {
      render(
        <PanelWidgetCatalog
          surface="desktop"
          variant="desktop-modal"
          onAdd={() => 'w-1'}
          onEditWidget={vi.fn()}
        />,
      );

      const card = screen.getByRole('button', { name: /panel.widget.clock/ });
      fireEvent.click(card);
      expect(screen.getByTestId('added-panel.widget.clock')).toBeInTheDocument();

      fireEvent.pointerLeave(card);
      expect(screen.queryByTestId('added-panel.widget.clock')).toBeNull();
    });

    // On-device (phone/kiosk) the add sheet closes on add, so the overlay would
    // never be seen - and there is no pointer to leave the card.
    it('does not add again while the overlay is up', () => {
      const onAdd = vi.fn(() => 'w-1');
      render(
        <PanelWidgetCatalog
          surface="desktop"
          variant="desktop-modal"
          onAdd={onAdd}
          onEditWidget={vi.fn()}
        />,
      );

      const card = screen.getByRole('button', { name: /panel.widget.clock/ });
      fireEvent.click(card);
      fireEvent.click(card);

      expect(onAdd).toHaveBeenCalledTimes(1);

      fireEvent.pointerLeave(card);
      fireEvent.click(card);
      expect(onAdd).toHaveBeenCalledTimes(2);
    });

    it('stays out of the on-device sheet', () => {
      render(<PanelWidgetCatalog surface="y70" onAdd={() => 'w-1'} onEditWidget={vi.fn()} />);

      fireEvent.click(screen.getByRole('button', { name: /panel.widget.clock/ }));

      expect(screen.queryByTestId('added-panel.widget.clock')).toBeNull();
    });
  });
});

describe('PanelWidgetCatalog glass aspect', () => {
  const rootOf = (container: HTMLElement) => container.firstElementChild as HTMLElement;
  const varOf = (container: HTMLElement, name: string) =>
    Number.parseFloat(rootOf(container).style.getPropertyValue(name));
  const scaleOf = (container: HTMLElement) => varOf(container, '--panel-scale');
  const isGlassTile = (container: HTMLElement) => /glassTile/.test(rootOf(container).className);

  it('makes a portrait single-widget tile taller than wide and scales content to the short side', () => {
    const { container } = render(<PanelWidgetCatalog surface="lcd-square" glassAspect={720 / 1280} onAdd={vi.fn()} />);
    const cell = varOf(container, '--panel-cell-size');

    expect(varOf(container, '--panel-row-size')).toBeGreaterThan(cell);
    expect(varOf(container, '--panel-content-scale')).toBe(cell);
    expect(scaleOf(container)).toBeCloseTo(cell / 90, 5);
    expect(isGlassTile(container)).toBe(true);
  });

  it('scales content to the row on landscape square-surface glass', () => {
    const { container } = render(<PanelWidgetCatalog surface="lcd-square" glassAspect={640 / 480} onAdd={vi.fn()} />);
    const row = varOf(container, '--panel-row-size');

    expect(row).toBeLessThan(varOf(container, '--panel-cell-size'));
    expect(varOf(container, '--panel-content-scale')).toBeCloseTo(row, 5);
    expect(scaleOf(container)).toBeCloseTo(row / 90, 5);
    expect(isGlassTile(container)).toBe(true);
  });

  it('gives the q60 strip its real glass shape', () => {
    const { container } = render(<PanelWidgetCatalog surface="q60" glassAspect={240 / 800} onAdd={vi.fn()} />);

    expect(varOf(container, '--panel-row-size')).toBeGreaterThan(varOf(container, '--panel-cell-size'));
    expect(isGlassTile(container)).toBe(true);
  });

  it('leaves square glass and grid surfaces exactly as before', () => {
    const square = render(<PanelWidgetCatalog surface="lcd-square" glassAspect={1} onAdd={vi.fn()} />);
    const cell = varOf(square.container, '--panel-cell-size');
    expect(varOf(square.container, '--panel-row-size')).toBe(cell);
    expect(scaleOf(square.container)).toBeCloseTo(cell / 90, 5);
    expect(isGlassTile(square.container)).toBe(false);
    square.unmount();

    const grid = render(<PanelWidgetCatalog surface="monitor" glassAspect={720 / 1280} onAdd={vi.fn()} />);
    expect(varOf(grid.container, '--panel-row-size')).toBe(varOf(grid.container, '--panel-cell-size'));
    expect(isGlassTile(grid.container)).toBe(false);
  });
});
