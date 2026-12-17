import { useEffect } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  useLightingWorkspace,
  WingmanLightingApplyButton,
  WingmanLightingList,
  WingmanLightingPreviewPane,
} from './WingmanLightingTab';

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

const toastPush = vi.hoisted(() => vi.fn());
vi.mock('../../common/Toast/Toast', () => ({
  useToastSafe: () => ({ push: toastPush }),
}));

const refreshList = vi.hoisted(() => vi.fn(() => Promise.resolve()));
const customState = vi.hoisted(() => ({
  loaded: true,
  raw: [] as { id: string; audio: boolean; fragHash?: string }[],
  useCustomEffects: vi.fn((...args: [boolean?]) => { void args; return customState.raw; }),
}));
const topic = vi.hoisted(() => ({ handler: null as null | (() => void), name: '' }));
vi.mock('../../../api/customEffects', () => ({
  CUSTOM_EFFECT_PREFIX: 'custom:',
  customEffectKey: (id: string) => `custom:${id}`,
  customEffectId: (key: string) => key.slice('custom:'.length),
  customEffectsLoaded: () => customState.loaded,
  refreshCustomEffects: refreshList,
  useCustomEffects: (enabled?: boolean) => customState.useCustomEffects(enabled),
}));
vi.mock('../../../hooks/useMultiplexSocket', () => ({
  useTopicCallback: (name: string, enabled: boolean, fn: () => void) => {
    if (enabled) {
      topic.name = name;
      topic.handler = fn;
    }
  },
}));
vi.mock('../../../hooks/useAudioState', () => ({
  useAudioState: () => ({ current: null }),
}));

const lighting = vi.hoisted(() => ({
  fetchCurrentSync: vi.fn(),
  fetchAnimateSettings: vi.fn(),
  setLightingPaused: vi.fn(),
  startAnimate: vi.fn(() => Promise.resolve({ error: false })),
  invalidateShaderSource: vi.fn(),
}));
vi.mock('../../../api/lighting', () => ({
  fetchCurrentSync: lighting.fetchCurrentSync,
  fetchAnimateSettings: lighting.fetchAnimateSettings,
  setLightingPaused: lighting.setLightingPaused,
  startAnimate: lighting.startAnimate,
  invalidateShaderSource: lighting.invalidateShaderSource,
}));

const code = (id: string, name: string, updatedAt: number) => ({
  id,
  name,
  updatedAt,
  marketId: null,
  marketAuthor: null,
  downloaded: null,
  recipe: { v: 1 as const, kind: 'code' as const, params: [], speed: 50, hue: 0, saturation: 1, contrast: 1 },
});
const studio = { id: 'fx1', name: 'Studio one', updatedAt: 5, marketId: null, marketAuthor: null, downloaded: null, recipe: { v: 1, blocks: [] } };
const library = vi.hoisted(() => ({
  list: [] as unknown[],
  useSavedEffects: vi.fn((...args: [boolean?]) => { void args; return library.list; }),
  rename: vi.fn(),
}));
vi.mock('../../../panel/widgets/lighting/studio/studioLibrary', () => ({
  EFFECT_NAME_MAX: 40,
  isCodeEffect: (s: { recipe: { kind?: string } }) => s.recipe.kind === 'code',
  useSavedEffects: (enabled?: boolean) => library.useSavedEffects(enabled),
  renameCodeEffect: (...a: unknown[]) => library.rename(...a),
}));

const studioPreview = vi.hoisted(() => ({ props: null as Record<string, unknown> | null }));
vi.mock('../../../panel/widgets/lighting/studio/StudioPreview', () => ({
  StudioPreview: (props: { effectKey: string; stateRef: { current: unknown } }) => {
    studioPreview.props = props as never;
    return <div data-testid="studio-preview">{props.effectKey}</div>;
  },
}));

// The shared card grid has its own suite; this stands in for its cards and hover actions.
const grid = vi.hoisted(() => ({ props: null as Record<string, unknown> | null }));
vi.mock('../../../panel/widgets/lighting/studio/CustomEffectsGrid', () => ({
  CustomEffectsGrid: (props: {
    query: string;
    effect: string | null;
    items?: { id: string; name: string }[];
    renameAriaLabel?: string;
    onSelect: (k: string) => void;
    onCreate?: () => void;
    createLabel?: string;
    onRename?: (e: unknown) => void;
    onDeleted?: (id: string, nextId: string | null) => void;
  }) => {
    grid.props = props as never;
    return (
      <div>
        <span data-testid="query">{props.query}</span>
        <span data-testid="selected">{props.effect ?? ''}</span>
        <span data-testid="order">{(props.items ?? []).map(i => i.id).join(',')}</span>
        {props.onCreate && <button type="button" onClick={props.onCreate}>{props.createLabel}</button>}
        <button type="button" onClick={() => props.onSelect('custom:wmbeacon')}>card-beacon</button>
        <button type="button" onClick={() => props.onSelect('custom:wmsweep')}>card-sweep</button>
        {props.onRename && <button type="button" onClick={() => props.onRename!(code('wmbeacon', 'Beacon', 2))}>rename-beacon</button>}
        {props.onRename && <button type="button" onClick={() => props.onRename!(code('wmsweep', 'Sweep', 1))}>rename-sweep</button>}
        {props.onDeleted && <button type="button" onClick={() => props.onDeleted!('wmbeacon', 'wmsweep')}>delete-beacon</button>}
        {props.onDeleted && <button type="button" onClick={() => props.onDeleted!('wmsweep', 'wmbeacon')}>delete-sweep</button>}
      </div>
    );
  },
}));

const probe: { current: ReturnType<typeof useLightingWorkspace> | null } = { current: null };
const onSelect = vi.fn();

function Harness({ enabled = true, gpuAvailable = true }: { enabled?: boolean; gpuAvailable?: boolean }) {
  const workspace = useLightingWorkspace(enabled);
  useEffect(() => { probe.current = workspace; });
  return (
    <div ref={workspace.columnRef}>
      <div data-testid="apply-slot"><WingmanLightingApplyButton workspace={workspace} /></div>
      <div ref={workspace.previewBlockRef}>
        <WingmanLightingPreviewPane workspace={workspace} />
      </div>
      <WingmanLightingList
        workspace={workspace}
        gpuAvailable={gpuAvailable}
        onSelect={(id) => { onSelect(id); workspace.select(id); }}
        onNew={workspace.startNew}
      />
    </div>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  customState.loaded = true;
  customState.raw = [
    { id: 'wmbeacon', audio: false, fragHash: 'hash-beacon-v1' },
    { id: 'wmsweep', audio: true, fragHash: 'hash-sweep-v1' },
  ];
  library.list = [code('wmbeacon', 'Beacon', 2), code('wmsweep', 'Sweep', 1), studio];
  library.rename.mockResolvedValue({ kind: 'ok' });
  lighting.fetchCurrentSync.mockResolvedValue({ sync: 'none', paused: false });
  lighting.fetchAnimateSettings.mockResolvedValue({ effect: 'rainbow', states: {}, templates: {} });
  lighting.setLightingPaused.mockResolvedValue({ paused: false });
  lighting.startAnimate.mockResolvedValue({ error: false });
  probe.current = null;
  grid.props = null;
  studioPreview.props = null;
});

describe('WingmanLightingTab', () => {
  it('lists only code effects in workspace order, with tile hover rename (via renameAriaLabel) and hover delete', () => {
    render(<Harness />);
    expect(grid.props).toMatchObject({ kind: 'code', renameAriaLabel: 'wingman.widgets.rename' });
    expect(screen.getByTestId('order')).toHaveTextContent('wmbeacon,wmsweep');
    expect(grid.props?.noCardDelete).toBeUndefined();
    expect(typeof grid.props?.onRename).toBe('function');
    expect(screen.getByText('wingman.lighting.catalog.title')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'wingman.widgets.rename' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'lighting.studio.delete' })).toBeNull();
  });

  it('does not fetch while disabled, and refreshes custom effects when returning to the tab', () => {
    const { rerender } = render(<Harness enabled={false} />);
    expect(customState.useCustomEffects).toHaveBeenCalledWith(false);
    expect(library.useSavedEffects).toHaveBeenCalledWith(false);
    expect(refreshList).not.toHaveBeenCalled();

    rerender(<Harness enabled={true} />);
    expect(customState.useCustomEffects).toHaveBeenLastCalledWith(true);
    expect(library.useSavedEffects).toHaveBeenLastCalledWith(true);
    expect(refreshList).toHaveBeenCalledTimes(1);

    rerender(<Harness enabled={false} />);
    rerender(<Harness enabled={true} />);
    expect(refreshList).toHaveBeenCalledTimes(2);
  });

  it('shows empty preview and empty list when Wingman has made none, even with Studio effects saved', () => {
    library.list = [studio];
    render(<Harness />);
    expect(screen.getByText('wingman.lighting.list.empty')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'wingman.lighting.preview.empty' })).toBeInTheDocument();
    expect(screen.queryByTestId('studio-preview')).toBeNull();
    expect(screen.queryByRole('button', { name: 'wingman.lighting.apply' })).toBeNull();
  });

  it('selects the newest effect into preview by default, and clicking another thumbnail selects without applying to devices', () => {
    render(<Harness />);
    expect(screen.getByTestId('studio-preview')).toHaveTextContent('custom:wmbeacon');
    expect(screen.getByTestId('selected')).toHaveTextContent('custom:wmbeacon');
    expect(lighting.startAnimate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText('card-sweep'));
    expect(onSelect).toHaveBeenCalledWith('wmsweep');
    expect(screen.getByTestId('studio-preview')).toHaveTextContent('custom:wmsweep');
    expect(screen.getByTestId('selected')).toHaveTextContent('custom:wmsweep');
    expect(lighting.startAnimate).not.toHaveBeenCalled();
  });

  it('applies the selected effect with its saved look, unpauses if paused, shows a toast on failure, and hides Apply on + New', async () => {
    lighting.fetchCurrentSync.mockResolvedValueOnce({ sync: 'custom:wmbeacon', paused: true });
    lighting.fetchAnimateSettings.mockResolvedValueOnce({
      effect: 'custom:wmbeacon',
      states: { 'custom:wmbeacon': { speed: 72, intensity: 0.9, hue: 0.35, colorize: 0.2, saturation: 1.4, contrast: 0.8, params: { u_glow: 0.9 } } },
      templates: {},
    });
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'wingman.lighting.apply' }));
    await waitFor(() => expect(lighting.startAnimate).toHaveBeenCalledTimes(1));
    expect(lighting.setLightingPaused).toHaveBeenCalledExactlyOnceWith(false);
    expect(lighting.startAnimate).toHaveBeenCalledWith('custom:wmbeacon', 72, 0.9, 0.35, 0.2, 1.4, 0.8, { u_glow: 0.9 }, true, undefined);
    expect(toastPush).not.toHaveBeenCalled();

    // Failure (e.g. HTTP 409 lighting disabled) shows a user-facing toast.
    lighting.startAnimate.mockResolvedValueOnce(null as never);
    fireEvent.click(screen.getByRole('button', { name: 'wingman.lighting.apply' }));
    await waitFor(() => expect(toastPush).toHaveBeenCalledWith({ title: 'wingman.lighting.applyFailed' }));

    fireEvent.click(screen.getByRole('button', { name: 'wingman.lighting.createNew' }));
    expect(probe.current?.selected).toBeNull();
    expect(screen.queryByTestId('studio-preview')).toBeNull();
    expect(screen.queryByRole('button', { name: 'wingman.lighting.apply' })).toBeNull();
  });

  it('refetches on lighting broadcasts, invalidates shader only when fragHash changes (skipping renames from any window), and keeps multi-effect focus', () => {
    const { rerender } = render(<Harness />);
    expect(topic.name).toBe('lighting');
    const initialRefreshes = refreshList.mock.calls.length;
    topic.handler!();
    expect(refreshList).toHaveBeenCalledTimes(initialRefreshes + 1);

    // Name-only rename (in this or another window) bumps updatedAt while keeping fragHash unchanged: no shader recompile.
    customState.raw = [
      { id: 'wmbeacon', audio: false, fragHash: 'hash-beacon-v1' },
      { id: 'wmsweep', audio: true, fragHash: 'hash-sweep-v1' },
    ];
    library.list = [code('wmbeacon', 'Renamed Beacon', 5), code('wmsweep', 'Sweep', 1), studio];
    rerender(<Harness />);
    expect(lighting.invalidateShaderSource).not.toHaveBeenCalled();

    // A shader save changes fragHash and invalidates the cached source.
    customState.raw = [
      { id: 'wmbeacon', audio: false, fragHash: 'hash-beacon-v2' },
      { id: 'wmsweep', audio: true, fragHash: 'hash-sweep-v1' },
    ];
    library.list = [code('wmbeacon', 'Renamed Beacon', 9), code('wmsweep', 'Sweep', 1), studio];
    rerender(<Harness />);
    expect(lighting.invalidateShaderSource).toHaveBeenCalledWith('custom:wmbeacon');

    // A newly created external effect takes selection.
    customState.raw = [...customState.raw, { id: 'wmnova', audio: false, fragHash: 'hash-nova-v1' }];
    library.list = [code('wmbeacon', 'Renamed Beacon', 9), code('wmsweep', 'Sweep', 1), code('wmnova', 'Nova', 20), studio];
    rerender(<Harness />);
    expect(screen.getByTestId('studio-preview')).toHaveTextContent('custom:wmnova');

    // Multi-effect draft turn: notifyWritten pins selection on the attached first effect even when the second lands with a higher updatedAt.
    probe.current!.notifyWritten('wmfirst', ['wmfirst', 'wmsecond']);
    customState.raw = [
      ...customState.raw,
      { id: 'wmfirst', audio: false, fragHash: 'h1' },
      { id: 'wmsecond', audio: false, fragHash: 'h2' },
    ];
    library.list = [
      ...library.list,
      code('wmfirst', 'First', 30),
      code('wmsecond', 'Second', 31),
    ];
    rerender(<Harness />);
    expect(screen.getByTestId('studio-preview')).toHaveTextContent('custom:wmfirst');
  });

  it('hands the GPU state and search text to the shared grid', () => {
    render(<Harness gpuAvailable={false} />);
    expect(grid.props).toMatchObject({ gpuAvailable: false });
    fireEvent.change(screen.getByRole('textbox', { name: 'lighting.effects.search' }), { target: { value: 'bea' } });
    expect(screen.getByTestId('query')).toHaveTextContent('bea');
  });

  it('renames an effect from its hover rename action, blocking duplicates and distinguishing server taken vs failure', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByText('rename-sweep'));
    const field = await screen.findByDisplayValue('Sweep');
    fireEvent.change(field, { target: { value: ' beacon ' } });
    expect(screen.getByText('lighting.studio.nameTaken')).toBeInTheDocument();

    // Server-side race collision shows nameTaken rather than generic failure.
    library.rename.mockResolvedValueOnce({ kind: 'taken' });
    fireEvent.change(field, { target: { value: 'Lighthouse' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(await screen.findByText('lighting.studio.nameTaken')).toBeInTheDocument();

    // Generic server failure shows rename.failed.
    library.rename.mockResolvedValueOnce({ kind: 'failed', error: 'HTTP 500' });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(await screen.findByText('wingman.lighting.rename.failed')).toBeInTheDocument();

    // Succeeding closes the prompt with the trimmed name.
    library.rename.mockResolvedValueOnce({ kind: 'ok' });
    fireEvent.change(field, { target: { value: '  Lighthouse ' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => expect(library.rename).toHaveBeenCalledTimes(3));
    expect(library.rename.mock.calls[2][0]).toMatchObject({ id: 'wmsweep' });
    expect(library.rename.mock.calls[2][1]).toBe('Lighthouse');
  });

  it('moves selection to the neighbor when the selected effect is deleted, and keeps selection when another is deleted', () => {
    render(<Harness />);
    expect(screen.getByTestId('studio-preview')).toHaveTextContent('custom:wmbeacon');
    fireEvent.click(screen.getByText('delete-sweep'));
    expect(screen.getByTestId('studio-preview')).toHaveTextContent('custom:wmbeacon');
    fireEvent.click(screen.getByText('delete-beacon'));
    expect(screen.getByTestId('studio-preview')).toHaveTextContent('custom:wmsweep');
  });
});
