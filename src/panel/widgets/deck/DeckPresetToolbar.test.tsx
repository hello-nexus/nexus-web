import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DeckPresetToolbar, deckPresetDisplayName, modeOnPick } from './DeckPresetToolbar';
import type { UseDeckInstanceResult } from './useDeckInstance';
import type { ImportDeckPresetResult, SetDeckPresetAppsResult } from '../../../api/deck';

const mockExport = vi.fn<(id: string) => Promise<boolean>>();
const mockImport = vi.fn<(file: File, allowPrivileged: boolean) => Promise<ImportDeckPresetResult>>();
const mockSetApps = vi.fn<(id: string, apps: unknown[]) => Promise<SetDeckPresetAppsResult>>();
vi.mock('../../../api/deck', async importOriginal => {
  const actual = await importOriginal<typeof import('../../../api/deck')>();
  return {
    ...actual,
    exportDeckPreset: (id: string) => mockExport(id),
    importDeckPreset: (file: File, mode?: string) => mockImport(file, mode),
    setDeckPresetApps: (id: string, apps: unknown[]) => mockSetApps(id, apps),
  };
});

const mockFindUsers = vi.fn<(presetId: string, selfInstanceId: string, dashboardName: string) => Promise<string[]>>();
const mockFindUsage = vi.fn<(presetId: string, selfInstanceId: string, dashboardName: string) => Promise<{ count: number; names: string[] }>>();
vi.mock('./deckPresetUsers', () => ({
  findOtherDeckPresetUsers: (presetId: string, selfInstanceId: string, dashboardName: string) => mockFindUsers(presetId, selfInstanceId, dashboardName),
  findOtherDeckPresetUsage: (presetId: string, selfInstanceId: string, dashboardName: string) => mockFindUsage(presetId, selfInstanceId, dashboardName),
}));

let deckTopicFrame: ((data: unknown) => void) | null = null;
vi.mock('../../../hooks/useMultiplexSocket', () => ({
  useTopicCallback: (_topic: string, _enabled: boolean, cb: (data: unknown) => void) => { deckTopicFrame = cb; },
}));

const mockPush = vi.fn();
vi.mock('../../../components/common/Toast/Toast', () => ({
  useToastSafe: () => ({ push: mockPush }),
}));

vi.mock('../lighting/page/PresetAppsModal', () => ({
  PresetAppsModal: ({ presetName, onSave, onClose }: { presetName: string; onSave: (a: unknown[]) => Promise<unknown>; onClose: () => void }) => (
    <div data-testid="apps-modal">
      {presetName}
      <button type="button" onClick={() => void onSave([{ id: 'a1', name: 'App' }])}>save-apps</button>
      <button type="button" onClick={onClose}>close-apps</button>
    </div>
  ),
}));

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}:${JSON.stringify(vars)}` : key),
    language: 'en',
  }),
}));

const PLACEHOLDER = 'panel.settings.deck.presets.placeholder';

function deckResult(over: Partial<UseDeckInstanceResult> = {}): UseDeckInstanceResult {
  return {
    instance: { mode: 'custom', activePresetId: 'p1' },
    preset: null,
    presets: [{ id: 'p1', name: 'A', cols: 2, rows: 2, pageCount: 1 }, { id: 'p2', name: 'B', cols: 2, rows: 2, pageCount: 1 }],
    target: null,
    loaded: true,
    error: false,
    retry: vi.fn(),
    setMode: vi.fn(),
    setShowPageNumbers: vi.fn(),
    activate: vi.fn(),
    createPreset: vi.fn(),
    renamePreset: vi.fn(),
    deletePreset: vi.fn(),
    canUndo: false,
    canRedo: false,
    undo: vi.fn(),
    redo: vi.fn(),
    reset: vi.fn(),
    endEditBurst: vi.fn(),
    ...over,
  } as UseDeckInstanceResult;
}

function setup(over: Partial<Parameters<typeof DeckPresetToolbar>[0]> = {}) {
  const props = {
    deck: deckResult(),
    instanceId: 'widget:w1',
    desktopActions: true,
    activatePreset: vi.fn(),
    onDelete: vi.fn(),
    onUndo: vi.fn(),
    onRedo: vi.fn(),
    onReset: vi.fn(),
    ...over,
  };
  render(<DeckPresetToolbar {...props} />);
  return props;
}

const open = () => fireEvent.click(screen.getByRole('button', { name: PLACEHOLDER }));
const optionNames = () => screen.getAllByRole('option').map(o => o.textContent);

beforeEach(() => {
  vi.clearAllMocks();
  mockFindUsers.mockResolvedValue([]);
  mockFindUsage.mockResolvedValue({ count: 0, names: [] });
  deckTopicFrame = null;
});

describe('DeckPresetToolbar - dropdown contents', () => {
  it('lists Recent Apps first, then presets, then the preset actions', () => {
    setup();
    open();
    expect(optionNames().slice(0, 3)).toEqual(['panel.settings.deck.mode.recentApps', 'A', 'B']);
    expect(screen.getByRole('option', { name: 'panel.settings.deck.presets.apps' })).toBeInTheDocument();
  });

  it('has no live setup to save while no preset is known yet', () => {
    setup({ deck: deckResult({ instance: null }) });
    open();
    expect(screen.queryByRole('option', { name: 'panel.settings.deck.presets.apps' })).toBeNull();
  });

  it('hides Apps and Export on a non-desktop surface', () => {
    setup({ desktopActions: false });
    open();
    expect(screen.queryByRole('option', { name: 'panel.settings.deck.presets.apps' })).toBeNull();
    expect(screen.queryByRole('option', { name: 'panel.settings.deck.presets.export' })).toBeNull();
    expect(screen.queryByRole('option', { name: 'panel.settings.deck.presets.delete' })).toBeNull();
    expect(screen.getByRole('option', { name: 'panel.settings.deck.mode.recentApps' })).toBeInTheDocument();
  });

  it('offers Import only when onImport is supplied', () => {
    setup();
    open();
    expect(screen.queryByRole('option', { name: 'panel.settings.deck.presets.importOption' })).toBeNull();
  });

  it('offers Import when onImport is supplied', () => {
    setup({ onImport: vi.fn() });
    open();
    expect(screen.getByRole('option', { name: 'panel.settings.deck.presets.importOption' })).toBeInTheDocument();
  });

  it('offers Import starter presets only when onImportStarters is supplied, and routes the pick to it', () => {
    setup();
    open();
    expect(screen.queryByRole('option', { name: 'panel.settings.deck.presets.importStartersOption' })).toBeNull();
    cleanup();
    const onImportStarters = vi.fn();
    setup({ onImportStarters });
    open();
    fireEvent.click(screen.getByRole('option', { name: 'panel.settings.deck.presets.importStartersOption' }));
    expect(onImportStarters).toHaveBeenCalled();
  });
});

describe('DeckPresetToolbar - Recent Apps entry', () => {
  it('selecting it sets the mode to recentApps', () => {
    const deck = deckResult();
    setup({ deck });
    open();
    fireEvent.click(screen.getByRole('option', { name: 'panel.settings.deck.mode.recentApps' }));
    expect(deck.setMode).toHaveBeenCalledWith('recentApps');
  });

  it('while active it offers no rename/apps/export/delete and no history controls', () => {
    setup({ deck: deckResult({ instance: { mode: 'recentApps', activePresetId: 'p1' }, canUndo: true }) });
    expect(screen.queryByRole('button', { name: 'panel.settings.deck.presets.undo' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'panel.settings.deck.presets.redo' })).toBeNull();
    open();
    for (const k of ['rename', 'apps', 'export', 'delete']) {
      expect(screen.queryByRole('option', { name: `panel.settings.deck.presets.${k}` })).toBeNull();
    }
  });

  it('picking a preset while in Recent Apps activates it with mode custom in the same call', () => {
    const deck = deckResult({ instance: { mode: 'recentApps', activePresetId: 'p1' } });
    const props = setup({ deck });
    open();
    fireEvent.click(screen.getByRole('option', { name: 'B' }));
    expect(deck.setMode).not.toHaveBeenCalled();
    expect(props.activatePreset).toHaveBeenCalledWith('p2', 'custom');
  });

  it('picking a preset in custom mode does not touch the mode', () => {
    const deck = deckResult();
    const props = setup({ deck });
    open();
    fireEvent.click(screen.getByRole('option', { name: 'B' }));
    expect(deck.setMode).not.toHaveBeenCalled();
    expect(props.activatePreset).toHaveBeenCalledWith('p2', undefined);
  });
});

describe('modeOnPick', () => {
  it('is custom only while in Recent Apps', () => {
    expect(modeOnPick({ instance: { mode: 'recentApps', activePresetId: 'p1' } })).toBe('custom');
    expect(modeOnPick({ instance: { mode: 'custom', activePresetId: 'p1' } })).toBeUndefined();
    expect(modeOnPick({ instance: null })).toBeUndefined();
  });
});

describe('DeckPresetToolbar - host wiring', () => {
  it('routes delete, undo, redo through the host callbacks', async () => {
    const props = setup({ deck: deckResult({ canUndo: true, canRedo: true }) });
    fireEvent.click(screen.getByRole('button', { name: 'panel.settings.deck.presets.undo' }));
    fireEvent.click(screen.getByRole('button', { name: 'panel.settings.deck.presets.redo' }));
    expect(props.onUndo).toHaveBeenCalledTimes(1);
    expect(props.onRedo).toHaveBeenCalledTimes(1);
    open();
    fireEvent.click(screen.getByRole('option', { name: 'panel.settings.deck.presets.delete' }));
    await waitFor(() => expect(screen.getByText('confirm.ok').closest('button')).not.toBeDisabled());
    fireEvent.click(screen.getByText('confirm.ok'));
    expect(props.onDelete).toHaveBeenCalledWith('p1');
  });

  it('names the other decks and widgets on the preset in the delete confirm', async () => {
    let resolve: (names: string[]) => void = () => {};
    mockFindUsers.mockReturnValue(new Promise(r => { resolve = r; }));
    const props = setup({ instanceId: 'widget:self' });
    open();
    fireEvent.click(screen.getByRole('option', { name: 'panel.settings.deck.presets.delete' }));
    expect(mockFindUsers).toHaveBeenCalledWith('p1', 'widget:self', 'nav.dashboard');
    expect(screen.getByText('confirm.ok').closest('button')).toBeDisabled();

    resolve(['Stream Deck +', 'HYTE Y70']);
    expect(await screen.findByText('panel.settings.deck.presets.deleteAlsoUsedBy:{"names":"Stream Deck + and HYTE Y70"}')).toBeInTheDocument();
    fireEvent.click(screen.getByText('confirm.ok'));
    expect(props.onDelete).toHaveBeenCalledWith('p1');
  });

  it('deletes the preset the confirm opened on when the active preset switches meanwhile', async () => {
    const props = {
      deck: deckResult(), instanceId: 'widget:w1', desktopActions: true,
      activatePreset: vi.fn(), onDelete: vi.fn(), onUndo: vi.fn(), onRedo: vi.fn(), onReset: vi.fn(),
    };
    const { rerender } = render(<DeckPresetToolbar {...props} />);
    open();
    fireEvent.click(screen.getByRole('option', { name: 'panel.settings.deck.presets.delete' }));
    rerender(<DeckPresetToolbar {...props} deck={deckResult({ instance: { mode: 'custom', activePresetId: 'p2' } })} />);
    expect(screen.getByText(/deleteConfirm:\{"name":"A"\}/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('confirm.ok').closest('button')).not.toBeDisabled());
    fireEvent.click(screen.getByText('confirm.ok'));
    expect(props.onDelete).toHaveBeenCalledWith('p1');
  });

  it('shows no note when no other deck or widget uses the preset', async () => {
    setup();
    open();
    fireEvent.click(screen.getByRole('option', { name: 'panel.settings.deck.presets.delete' }));
    await waitFor(() => expect(screen.getByText('confirm.ok').closest('button')).not.toBeDisabled());
    expect(screen.queryByText(/deleteAlsoUsedBy/)).toBeNull();
  });

  it('a newly created preset activates through the host activatePreset (or the custom-mode pick)', () => {
    const deck = deckResult({ createPreset: vi.fn().mockResolvedValue({ error: false }) });
    setup({ deck });
    open();
    fireEvent.click(screen.getByRole('option', { name: 'panel.settings.deck.presets.newOption' }));
    fireEvent.click(screen.getByRole('button', { name: 'panel.settings.deck.presets.new' }));
    expect(deck.createPreset).toHaveBeenCalledWith(expect.any(String), expect.any(Function), { fresh: true });
  });

  it('Duplicate current passes the active preset id as the copy source', () => {
    const deck = deckResult({ createPreset: vi.fn().mockResolvedValue({ error: false }) });
    setup({ deck });
    open();
    fireEvent.click(screen.getByRole('option', { name: 'panel.settings.deck.presets.newOption' }));
    fireEvent.click(screen.getByRole('button', { name: 'panel.settings.deck.presets.duplicateCurrent' }));
    expect(deck.createPreset).toHaveBeenCalledWith(expect.any(String), expect.any(Function), { copyOfPresetId: 'p1' });
  });

  it('Export calls exportDeckPreset with the active preset id', () => {
    setup();
    open();
    fireEvent.click(screen.getByRole('option', { name: 'panel.settings.deck.presets.export' }));
    expect(mockExport).toHaveBeenCalledWith('p1');
  });

  it('Import file... opens the hidden file picker', () => {
    setup();
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const clickSpy = vi.spyOn(input, 'click');
    open();
    fireEvent.click(screen.getByRole('option', { name: 'panel.settings.deck.presets.importFileOption' }));
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });

  it('renders no file input on a non-desktop surface', () => {
    setup({ desktopActions: false });
    expect(document.querySelector('input[type="file"]')).toBeNull();
  });
});

describe('DeckPresetToolbar - Apps... (per-preset app binding)', () => {
  it('opens the modal for the active preset and saves through setDeckPresetApps', async () => {
    mockSetApps.mockResolvedValue({ kind: 'ok', preset: { id: 'p1', name: 'A', cols: 2, rows: 2, pageCount: 1 } });
    setup();
    open();
    fireEvent.click(screen.getByRole('option', { name: 'panel.settings.deck.presets.apps' }));
    expect(screen.getByTestId('apps-modal')).toHaveTextContent('A');
    fireEvent.click(screen.getByText('save-apps'));
    await waitFor(() => expect(mockSetApps).toHaveBeenCalledWith('p1', [{ id: 'a1', name: 'App' }]));
    await waitFor(() => expect(screen.queryByTestId('apps-modal')).toBeNull());
  });
});

describe('DeckPresetToolbar - import file flow', () => {
  const IMPORTED: DeckPresetFull = { id: 'p-new', name: 'New', cols: 2, rows: 2, pageCount: 1, deck: { pages: [{ slots: [] }] } };
  const FILE = new File(['zip bytes'], 'Streaming.nexus-deck');
  const pickFile = () => fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [FILE] } });

  it('a successful import activates the imported preset', async () => {
    mockImport.mockResolvedValue({ kind: 'ok', preset: IMPORTED });
    const props = setup();
    pickFile();
    await waitFor(() => expect(props.activatePreset).toHaveBeenCalledWith('p-new', undefined));
    expect(mockImport).toHaveBeenCalledWith(FILE, 'ask');
  });

  it('a 409 conflict toasts the server message with no retry action', async () => {
    mockImport.mockResolvedValue({ kind: 'conflict', msg: 'Already exists.' });
    setup();
    pickFile();
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith({ title: 'Already exists.' }));
  });

  it('a privileged refusal asks, and keeping resends with keep', async () => {
    mockImport
      .mockResolvedValueOnce({ kind: 'privileged', kinds: ['hotkey'] })
      .mockResolvedValueOnce({ kind: 'ok', preset: IMPORTED });
    const props = setup();
    pickFile();
    fireEvent.click(await screen.findByRole('button', { name: 'presets.transfer.privileged.withThem' }));
    await waitFor(() => expect(mockImport).toHaveBeenLastCalledWith(FILE, 'keep'));
    await waitFor(() => expect(props.activatePreset).toHaveBeenCalledWith('p-new', undefined));
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('a transport failure toasts the generic import-failed message', async () => {
    mockImport.mockResolvedValue({ kind: 'failed' });
    setup();
    pickFile();
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith({ title: 'panel.settings.deck.presets.importFailed' }));
  });
});

describe('deckPresetDisplayName', () => {
  const t = (key: string) => `t:${key}`;

  it('translates a seeded default that still carries its seeded name', () => {
    expect(deckPresetDisplayName({ name: 'Essentials', templateId: 'default-essentials' }, t)).toBe('t:panel.settings.deck.defaultPreset.essentials');
    expect(deckPresetDisplayName({ name: 'Media', templateId: 'default-media' }, t)).toBe('t:panel.settings.deck.defaultPreset.media');
    expect(deckPresetDisplayName({ name: 'System', templateId: 'default-system' }, t)).toBe('t:panel.settings.deck.defaultPreset.system');
  });

  it('shows the user name once a default was renamed, and any other preset as is', () => {
    expect(deckPresetDisplayName({ name: 'My keys', templateId: 'default-media' }, t)).toBe('My keys');
    expect(deckPresetDisplayName({ name: 'Media', templateId: 'zoom' }, t)).toBe('Media');
    expect(deckPresetDisplayName({ name: 'Media' }, t)).toBe('Media');
  });
});

describe('DeckPresetToolbar - refused duplicate', () => {
  it('shows the create-failed text, not the cap message, when Duplicate current is refused', async () => {
    const deck = deckResult({ createPreset: vi.fn().mockResolvedValue({ error: true }) });
    setup({ deck });
    open();
    fireEvent.click(screen.getByRole('option', { name: 'panel.settings.deck.presets.newOption' }));
    fireEvent.click(screen.getByRole('button', { name: 'panel.settings.deck.presets.duplicateCurrent' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('panel.settings.deck.presets.createFailed');
  });
});

describe('DeckPresetToolbar - shared preset', () => {
  const BADGE = 'panel.settings.deck.presets.usedByCount:{"count":2}';
  const DUPLICATE = 'panel.settings.deck.presets.duplicateForThisDeck';

  it('badges the selector with the number of other users and names them in a tooltip', async () => {
    mockFindUsage.mockResolvedValue({ count: 2, names: ['Stream Deck +', 'HYTE Y70'] });
    setup({ instanceId: 'widget:self' });
    const badge = await screen.findByText(BADGE);
    expect(mockFindUsage).toHaveBeenCalledWith('p1', 'widget:self', 'nav.dashboard');
    expect(screen.getByRole('button', { name: PLACEHOLDER })).toContainElement(badge);
    fireEvent.pointerEnter(badge, { pointerType: 'mouse' });
    expect(await screen.findByRole('tooltip')).toHaveTextContent('panel.settings.deck.presets.usedBy:{"names":"Stream Deck + and HYTE Y70"}');
  });

  it('names the other users under the active preset in the open list', async () => {
    mockFindUsage.mockResolvedValue({ count: 2, names: ['Stream Deck +', 'HYTE Y70'] });
    setup();
    await screen.findByText(BADGE);
    open();
    expect(screen.getByRole('option', { name: /^A/ })).toHaveTextContent('panel.settings.deck.presets.usedBy:{"names":"Stream Deck + and HYTE Y70"}');
    expect(screen.getByRole('option', { name: 'B' })).not.toHaveTextContent(/usedBy/);
  });

  it('keeps the duplicate prompt titled when the preset stops being shared while it is open', async () => {
    mockFindUsage.mockResolvedValue({ count: 1, names: ['Stream Deck +'] });
    setup();
    await screen.findByText('panel.settings.deck.presets.usedByCount:{"count":1}');
    open();
    fireEvent.click(screen.getByRole('option', { name: DUPLICATE }));
    mockFindUsage.mockResolvedValue({ count: 0, names: [] });
    deckTopicFrame?.({ kind: 'active', instanceId: 'streamdeck:SN1' });
    await waitFor(() => expect(screen.queryByText(/usedByCount/)).toBeNull());
    expect(screen.getByRole('heading', { name: DUPLICATE })).toBeInTheDocument();
  });

  it('counts every other user even when two share a name', async () => {
    mockFindUsage.mockResolvedValue({ count: 3, names: ['Dashboard'] });
    setup();
    expect(await screen.findByText('panel.settings.deck.presets.usedByCount:{"count":3}')).toBeInTheDocument();
  });

  it('shows no badge and no duplicate action when no other deck uses the preset', async () => {
    setup();
    await waitFor(() => expect(mockFindUsage).toHaveBeenCalled());
    expect(screen.queryByText(/usedByCount/)).toBeNull();
    open();
    expect(screen.queryByRole('option', { name: DUPLICATE })).toBeNull();
    fireEvent.click(screen.getByRole('option', { name: 'panel.settings.deck.presets.newOption' }));
    expect(screen.getByRole('button', { name: 'panel.settings.deck.presets.duplicateCurrent' })).toBeInTheDocument();
  });

  it('shows no badge in Recent Apps mode', async () => {
    mockFindUsage.mockResolvedValue({ count: 2, names: ['Stream Deck +'] });
    setup({ deck: deckResult({ instance: { mode: 'recentApps', activePresetId: 'p1' } }) });
    await waitFor(() => expect(mockFindUsage).toHaveBeenCalled());
    expect(screen.queryByText(/usedByCount/)).toBeNull();
  });

  it('looks the users up again when another deck switches presets', async () => {
    setup();
    await waitFor(() => expect(mockFindUsage).toHaveBeenCalledTimes(1));
    mockFindUsage.mockResolvedValue({ count: 2, names: ['Stream Deck +'] });
    deckTopicFrame?.({ kind: 'active', instanceId: 'streamdeck:SN1' });
    expect(await screen.findByText(BADGE)).toBeInTheDocument();
    expect(mockFindUsage).toHaveBeenCalledTimes(2);
  });

  it('Duplicate for this deck copies the preset and activates the copy on this deck only', async () => {
    mockFindUsage.mockResolvedValue({ count: 2, names: ['Stream Deck +'] });
    const createPreset = vi.fn(async (_name: string, activate: (id: string) => void) => { activate('p9'); return { error: false, id: 'p9' }; });
    const props = setup({ deck: deckResult({ createPreset: createPreset as UseDeckInstanceResult['createPreset'] }) });
    await screen.findByText(BADGE);
    open();
    fireEvent.click(screen.getByRole('option', { name: DUPLICATE }));
    expect(screen.getByRole('heading', { name: DUPLICATE })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'panel.settings.deck.presets.duplicate' }));
    await waitFor(() => expect(createPreset).toHaveBeenCalledWith(expect.any(String), expect.any(Function), { copyOfPresetId: 'p1' }));
    expect(props.activatePreset).toHaveBeenCalledTimes(1);
    expect(props.activatePreset).toHaveBeenCalledWith('p9', undefined);
  });

  it('moves Duplicate current out of the create prompt while the duplicate action is offered', async () => {
    mockFindUsage.mockResolvedValue({ count: 1, names: ['Stream Deck +'] });
    setup();
    await screen.findByText('panel.settings.deck.presets.usedByCount:{"count":1}');
    open();
    fireEvent.click(screen.getByRole('option', { name: 'panel.settings.deck.presets.newOption' }));
    expect(screen.queryByRole('button', { name: 'panel.settings.deck.presets.duplicateCurrent' })).toBeNull();
  });
});
