import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WingmanLightingTab } from './WingmanLightingTab';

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
const topic = vi.hoisted(() => ({ handler: null as null | (() => void), name: '' }));
vi.mock('../../../api/customEffects', () => ({ customEffectKey: (id: string) => `custom:${id}`, refreshCustomEffects: refreshList }));
vi.mock('../../../hooks/useMultiplexSocket', () => ({
  useTopicCallback: (name: string, _enabled: boolean, fn: () => void) => { topic.name = name; topic.handler = fn; },
}));

const lighting = vi.hoisted(() => ({ startAnimate: vi.fn(() => Promise.resolve({})) }));
vi.mock('../../../api/lighting', () => ({ startAnimate: lighting.startAnimate }));

const code = (id: string, name: string, updatedAt: number) => ({ id, name, updatedAt, marketId: null, marketAuthor: null, downloaded: null, recipe: { v: 1, kind: 'code', params: [], speed: 50, hue: 0, saturation: 1, contrast: 1 } });
const studio = { id: 'fx1', name: 'Studio one', updatedAt: 5, marketId: null, marketAuthor: null, downloaded: null, recipe: { v: 1, blocks: [] } };
const library = vi.hoisted(() => ({ list: [] as unknown[], rename: vi.fn(), remove: vi.fn() }));
vi.mock('../../../panel/widgets/lighting/studio/studioLibrary', () => ({
  EFFECT_NAME_MAX: 40,
  isCodeEffect: (s: { recipe: { kind?: string } }) => s.recipe.kind === 'code',
  useSavedEffects: () => library.list,
  renameCodeEffect: (...a: unknown[]) => library.rename(...a),
  deleteEffect: (...a: unknown[]) => library.remove(...a),
}));

// The shared card grid has its own suite; this stands in for its cards.
const grid = vi.hoisted(() => ({ props: null as Record<string, unknown> | null }));
vi.mock('../../../panel/widgets/lighting/studio/CustomEffectsGrid', () => ({
  CustomEffectsGrid: (props: { query: string; effect: string | null; onSelect: (k: string) => void; onEditCode: (e: { name: string }) => void }) => {
    grid.props = props as never;
    return (
      <div>
        <span data-testid="query">{props.query}</span>
        <span data-testid="selected">{props.effect ?? ''}</span>
        <button type="button" onClick={() => props.onSelect('custom:wmbeacon')}>card-beacon</button>
        <button type="button" onClick={() => props.onEditCode({ name: 'Beacon' })}>edit-beacon</button>
      </div>
    );
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  library.list = [code('wmbeacon', 'Beacon', 2), code('wmsweep', 'Sweep', 1), studio];
  library.rename.mockResolvedValue(null);
  library.remove.mockResolvedValue(true);
});

const renderTab = () => {
  const onNew = vi.fn();
  const onEdit = vi.fn();
  render(<WingmanLightingTab onNew={onNew} onEdit={onEdit} />);
  return { onNew, onEdit };
};

describe('WingmanLightingTab', () => {
  it('lists only code effects, newest first, from the shared grid, with no tile delete', () => {
    renderTab();
    expect(grid.props).toMatchObject({ kind: 'code', newestFirst: true, noCardDelete: true });
    expect(screen.getByText('wingman.lighting.catalog.title')).toBeInTheDocument();
  });

  it('shows the empty note when Wingman has made none, even with Studio effects saved', () => {
    library.list = [studio];
    renderTab();
    expect(screen.getByText('wingman.lighting.list.empty')).toBeInTheDocument();
    expect(screen.queryByText('card-beacon')).toBeNull();
  });

  it('applies the effect on a click, selects it, and then offers Rename and Delete', () => {
    renderTab();
    expect(screen.queryByRole('button', { name: 'wingman.widgets.rename' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'lighting.studio.delete' })).toBeNull();
    fireEvent.click(screen.getByText('card-beacon'));
    expect(lighting.startAnimate).toHaveBeenCalledWith('custom:wmbeacon');
    expect(screen.getByTestId('selected')).toHaveTextContent('custom:wmbeacon');
    expect(screen.getByRole('button', { name: 'wingman.widgets.rename' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'lighting.studio.delete' })).toBeInTheDocument();
  });

  it('opens the chat for a new effect from +, and for an edit from the hover button', () => {
    const { onNew, onEdit } = renderTab();
    fireEvent.click(screen.getByRole('button', { name: 'wingman.lighting.createNew' }));
    expect(onNew).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText('edit-beacon'));
    expect(onEdit).toHaveBeenCalledWith({ name: 'Beacon' });
  });

  it('refetches the effect list when the service announces a lighting change, so a Wingman save shows up', () => {
    renderTab();
    expect(topic.name).toBe('lighting');
    expect(refreshList).not.toHaveBeenCalled();
    topic.handler!();
    expect(refreshList).toHaveBeenCalledTimes(1);
  });

  it('hands the GPU state to the cards', () => {
    render(<WingmanLightingTab gpuAvailable={false} onNew={() => {}} onEdit={() => {}} />);
    expect(grid.props).toMatchObject({ gpuAvailable: false });
  });

  it('hands the search text to the grid', () => {
    renderTab();
    fireEvent.change(screen.getByRole('textbox', { name: 'lighting.effects.search' }), { target: { value: 'bea' } });
    expect(screen.getByTestId('query')).toHaveTextContent('bea');
  });

  it('renames the selected effect to the trimmed name, and refuses a name another effect uses', async () => {
    renderTab();
    fireEvent.click(screen.getByText('card-beacon'));
    fireEvent.click(screen.getByRole('button', { name: 'wingman.widgets.rename' }));
    const field = await screen.findByDisplayValue('Beacon');
    fireEvent.change(field, { target: { value: ' sweep ' } });
    expect(screen.getByText('lighting.studio.nameTaken')).toBeInTheDocument();
    fireEvent.change(field, { target: { value: '  Lighthouse ' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => expect(library.rename).toHaveBeenCalledTimes(1));
    expect(library.rename.mock.calls[0][0]).toMatchObject({ id: 'wmbeacon' });
    expect(library.rename.mock.calls[0][1]).toBe('Lighthouse');
  });

  it('deletes the selected effect only after confirming', async () => {
    renderTab();
    fireEvent.click(screen.getByText('card-beacon'));
    fireEvent.click(screen.getByRole('button', { name: 'lighting.studio.delete' }));
    expect(library.remove).not.toHaveBeenCalled();
    expect(screen.getByText('lighting.studio.deleteMessage name=Beacon')).toBeInTheDocument();
    const confirm = screen.getAllByRole('button', { name: 'lighting.studio.delete' }).at(-1)!;
    fireEvent.click(confirm);
    await waitFor(() => expect(library.remove).toHaveBeenCalledWith('wmbeacon'));
    expect(screen.getByTestId('selected')).toHaveTextContent('');
  });
});
