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

const refreshList = vi.hoisted(() => vi.fn());
const customState = vi.hoisted(() => ({ loaded: true, raw: [] as { id: string; audio: boolean }[] }));
const topic = vi.hoisted(() => ({ handler: null as null | (() => void), name: '' }));
vi.mock('../../../api/customEffects', () => ({
  customEffectKey: (id: string) => `custom:${id}`,
  customEffectId: (key: string) => key.slice('custom:'.length),
  customEffectsLoaded: () => customState.loaded,
  refreshCustomEffects: refreshList,
  useCustomEffects: () => customState.raw,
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
  startAnimate: vi.fn(() => Promise.resolve({})),
  invalidateShaderSource: vi.fn(),
}));
vi.mock('../../../api/lighting', () => ({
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
const library = vi.hoisted(() => ({ list: [] as unknown[], rename: vi.fn() }));
vi.mock('../../../panel/widgets/lighting/studio/studioLibrary', () => ({
  EFFECT_NAME_MAX: 40,
  isCodeEffect: (s: { recipe: { kind?: string } }) => s.recipe.kind === 'code',
  useSavedEffects: () => library.list,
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
    onSelect: (k: string) => void;
    onRename?: (e: unknown) => void;
    onDeleted?: (id: string, nextId: string | null) => void;
  }) => {
    grid.props = props as never;
    return (
      <div>
        <span data-testid="query">{props.query}</span>
        <span data-testid="selected">{props.effect ?? ''}</span>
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

function Harness({ gpuAvailable = true }: { gpuAvailable?: boolean }) {
  const workspace = useLightingWorkspace(true);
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
  customState.raw = [{ id: 'wmbeacon', audio: false }, { id: 'wmsweep', audio: true }];
  library.list = [code('wmbeacon', 'Beacon', 2), code('wmsweep', 'Sweep', 1), studio];
  library.rename.mockResolvedValue(null);
  probe.current = null;
  grid.props = null;
  studioPreview.props = null;
});

describe('WingmanLightingTab', () => {
  it('lists only code effects, newest first, with tile hover rename and hover delete (no toolbar rename/delete)', () => {
    render(<Harness />);
    expect(grid.props).toMatchObject({ kind: 'code', newestFirst: true });
    expect(grid.props?.noCardDelete).toBeUndefined();
    expect(typeof grid.props?.onRename).toBe('function');
    expect(screen.getByText('wingman.lighting.catalog.title')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'wingman.widgets.rename' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'lighting.studio.delete' })).toBeNull();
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

  it('applies the selected effect via startAnimate only from the Apply button beside Preview, and hides Apply on + New', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'wingman.lighting.apply' }));
    expect(lighting.startAnimate).toHaveBeenCalledExactlyOnceWith('custom:wmbeacon');

    fireEvent.click(screen.getByRole('button', { name: 'wingman.lighting.createNew' }));
    expect(probe.current?.selected).toBeNull();
    expect(screen.queryByTestId('studio-preview')).toBeNull();
    expect(screen.queryByRole('button', { name: 'wingman.lighting.apply' })).toBeNull();
  });

  it('refetches on lighting broadcasts, invalidates shader source when an effect updates, and selects a newly saved effect', () => {
    const { rerender } = render(<Harness />);
    expect(topic.name).toBe('lighting');
    topic.handler!();
    expect(refreshList).toHaveBeenCalledTimes(1);

    library.list = [code('wmbeacon', 'Beacon', 9), code('wmsweep', 'Sweep', 1), studio];
    rerender(<Harness />);
    expect(lighting.invalidateShaderSource).toHaveBeenCalledWith('custom:wmbeacon');

    library.list = [code('wmbeacon', 'Beacon', 9), code('wmsweep', 'Sweep', 1), code('wmnova', 'Nova', 20), studio];
    rerender(<Harness />);
    expect(screen.getByTestId('studio-preview')).toHaveTextContent('custom:wmnova');
  });

  it('hands the GPU state and search text to the shared grid', () => {
    render(<Harness gpuAvailable={false} />);
    expect(grid.props).toMatchObject({ gpuAvailable: false });
    fireEvent.change(screen.getByRole('textbox', { name: 'lighting.effects.search' }), { target: { value: 'bea' } });
    expect(screen.getByTestId('query')).toHaveTextContent('bea');
  });

  it('renames an effect from its hover rename action, trimming and blocking duplicate names', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByText('rename-sweep'));
    const field = await screen.findByDisplayValue('Sweep');
    fireEvent.change(field, { target: { value: ' beacon ' } });
    expect(screen.getByText('lighting.studio.nameTaken')).toBeInTheDocument();
    fireEvent.change(field, { target: { value: '  Lighthouse ' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => expect(library.rename).toHaveBeenCalledTimes(1));
    expect(library.rename.mock.calls[0][0]).toMatchObject({ id: 'wmsweep' });
    expect(library.rename.mock.calls[0][1]).toBe('Lighthouse');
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
