import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PerfOverlaySection } from './PerfOverlaySection';
import {
  deletePerfOverlayPreset, resetPerfOverlayPart, fetchPerfOverlay, fetchPerfOverlaySources, patchPerfOverlay, renamePerfOverlayPreset, savePerfOverlayPreset,
  setPerfOverlayEditing, type PerfOverlayState,
} from '../../../api/perfOverlay';
import { metricItem, SOURCES, stateOf } from './perfOverlayFixtures';
import { applyPatchLocally } from './perfOverlayMetrics';

vi.mock('../../../lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, string | number>) => (vars ? `${key}:${Object.values(vars).join('|')}` : key),
  }),
}));

vi.mock('../../../api/perfOverlay', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../api/perfOverlay')>()),
  fetchPerfOverlay: vi.fn(),
  patchPerfOverlay: vi.fn(),
  savePerfOverlayPreset: vi.fn(),
  resetPerfOverlayPart: vi.fn(),
  fetchPerfOverlaySources: vi.fn(),
  setPerfOverlayEditing: vi.fn(),
  renamePerfOverlayPreset: vi.fn(),
  deletePerfOverlayPreset: vi.fn(),
}));

// A stand-in for the shared picker: it shows what it was given and reports a choice.
vi.mock('../../../panel/widgets/monitoring/picker/SensorPicker', () => ({
  SensorPicker: ({ source, category, sensor, disabled, placeholder, onChange }: {
    source?: { categories: readonly string[]; optionsFor: (c: string) => { value: string }[] }; category: string; sensor: string; disabled?: boolean; placeholder?: string;
    onChange: (s: { category: string; sensor: string }, r: unknown) => void;
  }) => (
    <div
      data-testid="sensor-picker" data-category={category} data-sensor={sensor} data-categories={(source?.categories ?? []).join(',')}
      data-options={(source?.optionsFor(category) ?? []).map(o => o.value).join(',')} data-disabled={disabled ? 'true' : 'false'} data-placeholder={placeholder ?? ''}
    >
      <button type="button" onClick={() => onChange({ category, sensor: 'mb/fan/3' }, undefined)}>pick-mb-fan</button>
      <button type="button" onClick={() => onChange({ category, sensor: 'unknown-id' }, undefined)}>pick-unknown</button>
      <button type="button" onClick={() => onChange({ category, sensor: 'm:gpu.load' }, undefined)}>pick-gpu-load</button>
      <button type="button" onClick={() => onChange({ category: 'gpu', sensor: 'gpu/0/fan/1' }, undefined)}>pick-other-category</button>
      <button type="button" onClick={() => onChange({ category: 'quick', sensor: 'm:fps' }, undefined)}>pick-quick-first</button>
    </div>
  ),
}));

const topic = vi.hoisted(() => ({ cbs: {} as Record<string, () => void> }));
vi.mock('../../../hooks/useMultiplexSocket', () => ({
  useTopicCallback: (name: string, _enabled: boolean, cb: () => void) => { topic.cbs[name] = cb; },
}));

vi.mock('../../../api/displays', () => ({
  fetchDisplayTopology: vi.fn(async () => ({
    displays: [
      { id: 'disp-1', number: 1, name: 'Main', isPrimary: true },
      { id: 'disp-2', number: 2, name: 'Side', isPrimary: false },
    ],
  })),
}));

// dnd-kit pointer drags do not run in jsdom: the list is replaced by rows plus a button that reports a reversed order.
vi.mock('../../common/SortableList/SortableList', () => ({
  SortableList: ({ ids, onReorder, renderRow }: {
    ids: string[]; onReorder: (ids: string[]) => void;
    renderRow: (id: string, args: Record<string, unknown>) => React.ReactNode;
  }) => (
    <div>
      {ids.map(id => (
        <div key={id}>
          {renderRow(id, { ref: () => {}, style: {}, attributes: {}, listeners: {}, isDragging: false, placeholderClassName: '' })}
        </div>
      ))}
      <button type="button" onClick={() => onReorder([...ids].reverse())}>test-reverse</button>
    </div>
  ),
}));

const rowButton = (re: RegExp) => screen.getAllByRole('button', { expanded: false, name: re })[0]!;
const rows = () => screen.getAllByRole('listitem');
const resetButtons = () => screen.getAllByRole('button', { name: 'settings.perfOverlay.presets.resetDefaults' });
// Position, then Look (the left column), then Data (the right one).
const POSITION_RESET = 0;
const LOOK_RESET = 1;
const DATA_RESET = 2;
const lastPatch = () => vi.mocked(patchPerfOverlay).mock.calls.at(-1)![0];

// The mocked service keeps what it is sent, so a refetch after a write reads it back as the real one does.
let server = stateOf();

async function openModal(patch: Partial<PerfOverlayState> = {}) {
  server = stateOf(patch);
  render(<PerfOverlaySection serviceOnline platform="windows" />);
  fireEvent.click(await screen.findByRole('button', { name: 'settings.perfOverlay.customize.action' }));
  return screen.findByRole('dialog', { name: 'settings.perfOverlay.modal.title' });
}

describe('PerfOverlaySection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    server = stateOf();
    vi.mocked(fetchPerfOverlay).mockImplementation(async () => server);
    vi.mocked(patchPerfOverlay).mockImplementation(async patch => { server = applyPatchLocally(server, patch); return server; });
    vi.mocked(setPerfOverlayEditing).mockResolvedValue({ response: null, status: 200 });
    vi.mocked(savePerfOverlayPreset).mockResolvedValue({ kind: 'ok', state: stateOf() });
    vi.mocked(renamePerfOverlayPreset).mockResolvedValue({ kind: 'ok', state: stateOf() });
    vi.mocked(deletePerfOverlayPreset).mockResolvedValue({ kind: 'ok', state: stateOf() });
    vi.mocked(resetPerfOverlayPart).mockResolvedValue({ kind: 'ok', state: stateOf() });
    vi.mocked(fetchPerfOverlaySources).mockResolvedValue(SOURCES);
  });

  it('macOS: renders nothing and never asks the service', () => {
    const { container } = render(<PerfOverlaySection serviceOnline platform="macos" />);
    expect(container).toBeEmptyDOMElement();
    expect(fetchPerfOverlay).not.toHaveBeenCalled();
  });

  it('renders nothing when the service reports it unsupported', async () => {
    server = stateOf({ supported: false });
    const { container } = render(<PerfOverlaySection serviceOnline platform="windows" />);
    await waitFor(() => expect(fetchPerfOverlay).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the three-way visibility selector and a Customize button, and posts mode', async () => {
    server = stateOf({ mode: 'off' });
    render(<PerfOverlaySection serviceOnline platform="windows" />);
    const group = await screen.findByRole('radiogroup', { name: 'settings.perfOverlay.master.label' });
    expect(within(group).getByRole('radio', { name: 'settings.perfOverlay.visibility.off' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('button', { name: 'settings.perfOverlay.customize.action' })).toBeInTheDocument();
    expect(screen.queryByText('settings.perfOverlay.position.label')).toBeNull();
    expect(screen.queryByText('settings.perfOverlay.size.label')).toBeNull();
    fireEvent.click(within(group).getByRole('radio', { name: 'settings.perfOverlay.visibility.games' }));
    await waitFor(() => expect(patchPerfOverlay).toHaveBeenCalledWith({ mode: 'games' }));
    fireEvent.click(within(group).getByRole('radio', { name: 'settings.perfOverlay.visibility.always' }));
    await waitFor(() => expect(patchPerfOverlay).toHaveBeenCalledWith({ mode: 'always' }));
  });

  it('follows an external mode change via the prefs topic', async () => {
    server = stateOf({ mode: 'off' });
    render(<PerfOverlaySection serviceOnline platform="windows" />);
    const group = await screen.findByRole('radiogroup', { name: 'settings.perfOverlay.master.label' });
    expect(within(group).getByRole('radio', { name: 'settings.perfOverlay.visibility.off' })).toHaveAttribute('aria-checked', 'true');
    server = stateOf({ mode: 'games' });
    await act(async () => { topic.cbs.prefs!(); });
    await waitFor(() => expect(within(group).getByRole('radio', { name: 'settings.perfOverlay.visibility.games' })).toHaveAttribute('aria-checked', 'true'));
  });

  it('disables Customize while the service is offline', async () => {
    const { rerender } = render(<PerfOverlaySection serviceOnline platform="windows" />);
    await screen.findByRole('button', { name: 'settings.perfOverlay.customize.action' });
    rerender(<PerfOverlaySection serviceOnline={false} platform="windows" />);
    expect(screen.getByRole('button', { name: 'settings.perfOverlay.customize.action' })).toBeDisabled();
  });

  describe('modal', () => {
    it('opens from Customize with five built-in cards and the saved preset, and no big preview', async () => {
      const dialog = await openModal();
      expect(within(dialog).queryByRole('img')).toBeNull();
      for (const id of ['fps', 'frames', 'strip', 'standard', 'detailed']) {
        expect(within(dialog).getByRole('button', { name: `settings.perfOverlay.preset.${id}` })).toBeInTheDocument();
      }
      expect(within(dialog).getByRole('button', { name: 'My strip' })).toBeInTheDocument();
    });

    it('highlights the selected preset and applies another on click', async () => {
      const dialog = await openModal();
      expect(within(dialog).getByRole('button', { name: 'settings.perfOverlay.preset.standard' })).toHaveAttribute('aria-pressed', 'true');
      fireEvent.click(within(dialog).getByRole('button', { name: 'settings.perfOverlay.preset.strip' }));
      await waitFor(() => expect(patchPerfOverlay).toHaveBeenCalledWith({ preset: 'strip' }));
      await waitFor(() => expect(within(dialog).getByRole('button', { name: 'settings.perfOverlay.preset.strip' })).toHaveAttribute('aria-pressed', 'true'));
    });


    it('shows no Edited badge and no tabs', async () => {
      const dialog = await openModal();
      expect(within(dialog).queryByText(/edited/i)).toBeNull();
      expect(within(dialog).queryByRole('tab')).toBeNull();
    });

    it('titles the presets row like the other containers, with no heading of its own', async () => {
      const dialog = await openModal();
      const titles = ['presets.label', 'position.label', 'tab.look', 'tab.data'].map(k => within(dialog).getByText(`settings.perfOverlay.${k}`, { selector: 'h2, h3, h4, span, div' }));
      expect(new Set(titles.map(t => t.className)).size).toBe(1);
    });

    it('lays out Position, Look and Data as containers in one view', async () => {
      const dialog = await openModal();
      for (const title of ['position.label', 'tab.look', 'tab.data']) {
        expect(within(dialog).getByText(`settings.perfOverlay.${title}`, { selector: 'h2, h3, h4, span, div' })).toBeInTheDocument();
      }
      expect(within(dialog).getByRole('button', { name: 'settings.perfOverlay.position.anchor' })).toBeInTheDocument();
      expect(within(dialog).getByRole('radiogroup', { name: 'settings.perfOverlay.look.layout' })).toBeInTheDocument();
      expect(within(dialog).getAllByRole('listitem')).toHaveLength(4);
    });

    it('has a Reset to defaults at the bottom of each of the three containers, disabled until the part differs', async () => {
      await openModal();
      expect(resetButtons()).toHaveLength(3);
      resetButtons().forEach(b => expect(b).toBeDisabled());
    });

    it('enables each Reset only for its own part', async () => {
      await openModal({ resettable: { data: true, look: false, position: true } });
      expect(resetButtons()[POSITION_RESET]).toBeEnabled();
      expect(resetButtons()[LOOK_RESET]).toBeDisabled();
      expect(resetButtons()[DATA_RESET]).toBeEnabled();
    });

    it('asks first, then resets the part and applies the answer', async () => {
      await openModal({ resettable: { data: true, look: true, position: true } });
      fireEvent.click(resetButtons()[LOOK_RESET]!);
      expect(resetPerfOverlayPart).not.toHaveBeenCalled();
      expect(await screen.findByText(/reset\.confirmLook/)).toBeInTheDocument();
      const buttons = screen.getAllByRole('button', { name: 'settings.perfOverlay.presets.resetDefaults' });
      fireEvent.click(buttons[buttons.length - 1]!);
      await waitFor(() => expect(resetPerfOverlayPart).toHaveBeenCalledWith('look'));
    });

    it('resets the data and the position parts too', async () => {
      await openModal({ resettable: { data: true, look: true, position: true } });
      for (const [index, part] of [[DATA_RESET, 'data'], [POSITION_RESET, 'position']] as const) {
        fireEvent.click(resetButtons()[index]!);
        const buttons = await screen.findAllByRole('button', { name: 'settings.perfOverlay.presets.resetDefaults' });
        fireEvent.click(buttons[buttons.length - 1]!);
        await waitFor(() => expect(resetPerfOverlayPart).toHaveBeenCalledWith(part));
      }
    });

    it('cancelling the reset confirm sends nothing', async () => {
      await openModal({ resettable: { data: true, look: false, position: false } });
      fireEvent.click(resetButtons()[DATA_RESET]!);
      fireEvent.click(await screen.findByRole('button', { name: 'confirm.cancel' }));
      expect(resetPerfOverlayPart).not.toHaveBeenCalled();
    });

    it('keeps the reset confirm open with an error when the reset is refused', async () => {
      await openModal({ resettable: { data: true, look: false, position: false } });
      vi.mocked(resetPerfOverlayPart).mockResolvedValueOnce({ kind: 'failed' });
      fireEvent.click(resetButtons()[DATA_RESET]!);
      const buttons = await screen.findAllByRole('button', { name: 'settings.perfOverlay.presets.resetDefaults' });
      fireEvent.click(buttons[buttons.length - 1]!);
      expect(await screen.findByText('settings.perfOverlay.presets.resetFailed')).toBeInTheDocument();
    });

    it('hides the Data and Look resets for a saved preset, which has nothing shipped to restore; Position stays', async () => {
      await openModal({ preset: 'u-1', resettable: { data: true, look: true, position: true } });
      expect(resetButtons()).toHaveLength(1);
      expect(resetButtons()[0]).toBeEnabled();
    });

    it('keeps rename and delete for a saved preset', async () => {
      const dialog = await openModal({ preset: 'u-1' });
      expect(within(dialog).getByRole('button', { name: 'settings.perfOverlay.presets.renameNamed:My strip' })).toBeInTheDocument();
    });

    it('sends a look edit as a plain patch, with nothing about a modified state', async () => {
      await openModal();
      fireEvent.click(await screen.findByRole('switch', { name: /look\.outline/ }));
      await waitFor(() => expect(patchPerfOverlay).toHaveBeenCalledWith({ outline: false }));
    });

    it('has no Save as preset button, but a dashed new-preset tile after the last card that opens the save prompt', async () => {
      const dialog = await openModal();
      expect(within(dialog).queryByRole('button', { name: 'settings.perfOverlay.presets.save' })).toBeNull();
      const tile = within(dialog).getByRole('button', { name: 'settings.perfOverlay.presets.createTitle' });
      expect(tile.className).toContain('addTile');
      const cards = tile.closest('[class*="cards"]')!;
      expect(cards.lastElementChild).toBe(tile.parentElement);
      fireEvent.click(tile);
      expect(await screen.findByRole('textbox')).toBeInTheDocument();
    });

    it('disables the new-preset tile at the preset cap, with the cap shown on hover', async () => {
      const saved = Array.from({ length: 20 }, (_, n) => ({ id: `u-${n}`, builtIn: false, name: `P${n}`, config: stateOf().presets[0]!.config }));
      const dialog = await openModal({ presets: [...stateOf().presets.filter(p => p.builtIn), ...saved] });
      const tile = within(dialog).getByRole('button', { name: 'settings.perfOverlay.presets.createTitle' });
      expect(tile).toBeDisabled();
    });

    it('saves the current look as a new preset', async () => {
      await openModal();
      fireEvent.click(screen.getByRole('button', { name: 'settings.perfOverlay.presets.createTitle' }));
      const input = await screen.findByRole('textbox');
      fireEvent.change(input, { target: { value: '  Night run ' } });
      const buttons = screen.getAllByRole('button', { name: 'settings.perfOverlay.presets.save' });
      fireEvent.click(buttons[buttons.length - 1]!);
      await waitFor(() => expect(savePerfOverlayPreset).toHaveBeenCalledWith('Night run'));
    });

    it('refuses a name a saved preset already has, without writing', async () => {
      await openModal();
      fireEvent.click(screen.getByRole('button', { name: 'settings.perfOverlay.presets.createTitle' }));
      fireEvent.change(await screen.findByRole('textbox'), { target: { value: 'my strip' } });
      expect(await screen.findByText('settings.perfOverlay.presets.duplicateName')).toBeInTheDocument();
      expect(savePerfOverlayPreset).not.toHaveBeenCalled();
    });

    it('renames a saved preset', async () => {
      const dialog = await openModal();
      fireEvent.click(within(dialog).getByRole('button', { name: 'settings.perfOverlay.presets.renameNamed:My strip' }));
      const input = await screen.findByRole('textbox');
      expect(input).toHaveValue('My strip');
      expect(screen.queryByText('settings.perfOverlay.presets.renameDefaultHint')).toBeNull();
      fireEvent.change(input, { target: { value: 'Renamed' } });
      const buttons = screen.getAllByRole('button', { name: 'settings.perfOverlay.presets.rename' });
      fireEvent.click(buttons[buttons.length - 1]!);
      await waitFor(() => expect(renamePerfOverlayPreset).toHaveBeenCalledWith('u-1', 'Renamed'));
    });

    it('offers rename on every preset, built-ins included, and delete only on a saved one', async () => {
      const dialog = await openModal();
      expect(within(dialog).getAllByRole('button', { name: /presets\.renameNamed/ })).toHaveLength(6);
      expect(within(dialog).getAllByRole('button', { name: /presets\.deleteNamed/ })).toHaveLength(1);
    });

    it('renames a built-in, prefilled with its shown name, with a hint about the default', async () => {
      const dialog = await openModal();
      fireEvent.click(within(dialog).getByRole('button', { name: 'settings.perfOverlay.presets.renameNamed:settings.perfOverlay.preset.strip' }));
      const input = await screen.findByRole('textbox');
      expect(input).toHaveValue('settings.perfOverlay.preset.strip');
      expect(screen.getByText('settings.perfOverlay.presets.renameDefaultHint')).toBeInTheDocument();
      fireEvent.change(input, { target: { value: 'Night' } });
      const buttons = screen.getAllByRole('button', { name: 'settings.perfOverlay.presets.rename' });
      fireEvent.click(buttons[buttons.length - 1]!);
      await waitFor(() => expect(renamePerfOverlayPreset).toHaveBeenCalledWith('strip', 'Night'));
    });

    it('clearing a built-in name, or typing its default text, restores the default (an empty name)', async () => {
      const dialog = await openModal();
      const open = async () => {
        fireEvent.click(within(dialog).getByRole('button', { name: 'settings.perfOverlay.presets.renameNamed:settings.perfOverlay.preset.fps' }));
        return screen.findByRole('textbox');
      };
      fireEvent.change(await open(), { target: { value: '' } });
      let buttons = screen.getAllByRole('button', { name: 'settings.perfOverlay.presets.rename' });
      fireEvent.click(buttons[buttons.length - 1]!);
      await waitFor(() => expect(renamePerfOverlayPreset).toHaveBeenLastCalledWith('fps', ''));
      fireEvent.change(await open(), { target: { value: 'settings.perfOverlay.preset.fps' } });
      buttons = screen.getAllByRole('button', { name: 'settings.perfOverlay.presets.rename' });
      fireEvent.click(buttons[buttons.length - 1]!);
      await waitFor(() => expect(renamePerfOverlayPreset).toHaveBeenCalledTimes(2));
      expect(renamePerfOverlayPreset).toHaveBeenLastCalledWith('fps', '');
    });

    it('marks a user-set card name to be shown as typed, not capitalized', async () => {
      const presets = stateOf().presets.map(p => (p.id === 'fps' ? { ...p, name: 'quick look' } : p));
      const dialog = await openModal({ presets });
      const caption = within(dialog).getAllByText('quick look').find(el => el.className.includes('keepCaseLabel'));
      expect(caption).toBeTruthy();
    });

    it('lets a frame stat row pick any source, on Quick at its metric', async () => {
      await openModal({ items: [metricItem('i1', 'fps', 'FPS')] });
      fireEvent.click(rowButton(/item\.fps/));
      const picker = screen.getByTestId('sensor-picker');
      expect(picker).toHaveAttribute('data-disabled', 'false');
      expect(picker).toHaveAttribute('data-category', 'quick');
      expect(picker).toHaveAttribute('data-sensor', 'm:fps');
    });

    it('shows a name the user set verbatim, and refuses a name another preset shows', async () => {
      const presets = stateOf().presets.map(p => (p.id === 'fps' ? { ...p, name: 'Quick look' } : p));
      const dialog = await openModal({ presets });
      expect(within(dialog).getByRole('button', { name: 'Quick look' })).toBeInTheDocument();
      expect(within(dialog).queryByRole('button', { name: 'settings.perfOverlay.preset.fps' })).toBeNull();
      fireEvent.click(within(dialog).getByRole('button', { name: 'settings.perfOverlay.presets.renameNamed:Quick look' }));
      fireEvent.change(await screen.findByRole('textbox'), { target: { value: 'my strip' } });
      expect(await screen.findByText('settings.perfOverlay.presets.duplicateName')).toBeInTheDocument();
      expect(renamePerfOverlayPreset).not.toHaveBeenCalled();
    });

    it('deletes a saved preset after confirming', async () => {
      const dialog = await openModal();
      fireEvent.click(within(dialog).getByRole('button', { name: 'settings.perfOverlay.presets.deleteNamed:My strip' }));
      expect(deletePerfOverlayPreset).not.toHaveBeenCalled();
      const buttons = await screen.findAllByRole('button', { name: 'settings.perfOverlay.presets.delete' });
      fireEvent.click(buttons[buttons.length - 1]!);
      await waitFor(() => expect(deletePerfOverlayPreset).toHaveBeenCalledWith('u-1'));
    });

    it('keeps the rename and delete of a saved preset in its name row, away from the thumbnail', async () => {
      const dialog = await openModal();
      const rename = within(dialog).getByRole('button', { name: 'settings.perfOverlay.presets.renameNamed:My strip' });
      const nameRow = within(dialog).getByRole('button', { name: 'My strip' }).parentElement!;
      expect(nameRow.contains(rename)).toBe(true);
    });

    it('lists only the shown items, as one-liners with no on/off switch and no pencil', async () => {
      const dialog = await openModal();
      expect(rows()).toHaveLength(4);
      expect(within(dialog).queryByRole('switch', { name: /item\.toggle/ })).toBeNull();
      expect(screen.queryByRole('button', { name: /edit/i })).toBeNull();
      const row = rowButton(/item\.gpu\.load/);
      expect(row).toHaveTextContent('GPU');
      expect(row).toHaveTextContent('settings.perfOverlay.mode.number');
    });

    it('puts the mode word before the color chip in each collapsed row', async () => {
      await openModal();
      const row = rowButton(/item\.gpu\.load/);
      const kids = [...row.children].map(c => c.className);
      const at = (frag: string) => kids.findIndex(c => c.includes(frag));
      expect(at('rowLabel')).toBeLessThan(at('rowSource'));
      expect(at('rowSource')).toBeLessThan(at('rowMode'));
      expect(at('rowMode')).toBeLessThan(at('rowDot'));
    });

    it('opens the options under a row on click, one row at a time, and collapses on a second click', async () => {
      await openModal();
      expect(screen.queryByRole('textbox', { name: 'settings.perfOverlay.data.label' })).toBeNull();
      fireEvent.click(rowButton(/item\.gpu\.load/));
      expect(screen.getByRole('textbox', { name: 'settings.perfOverlay.data.label' })).toHaveValue('GPU');
      expect(screen.getByRole('radiogroup', { name: 'settings.perfOverlay.data.displayAs' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'settings.perfOverlay.data.remove' })).toBeInTheDocument();
      fireEvent.click(rowButton(/item\.cpu\.load/));
      expect(screen.getAllByRole('textbox', { name: 'settings.perfOverlay.data.label' })).toHaveLength(1);
      expect(screen.getByRole('textbox', { name: 'settings.perfOverlay.data.label' })).toHaveValue('CPU');
      fireEvent.click(screen.getByRole('button', { expanded: true, name: /item\.cpu\.load/ }));
      expect(screen.queryByRole('textbox', { name: 'settings.perfOverlay.data.label' })).toBeNull();
    });

    it('renames a row on Enter, trimmed and capped at six characters', async () => {
      await openModal();
      fireEvent.click(rowButton(/item\.gpu\.load/));
      const input = screen.getByRole('textbox', { name: 'settings.perfOverlay.data.label' });
      fireEvent.change(input, { target: { value: '  ABCDEFGH ' } });
      fireEvent.keyDown(input, { key: 'Enter' });
      await waitFor(() => expect(lastPatch().items![0]!.label).toBe('ABCDEF'));
    });

    it('refuses an empty label and shows the saved one again', async () => {
      await openModal();
      fireEvent.click(rowButton(/item\.gpu\.load/));
      const input = screen.getByRole('textbox', { name: 'settings.perfOverlay.data.label' });
      fireEvent.change(input, { target: { value: '   ' } });
      fireEvent.blur(input);
      expect(patchPerfOverlay).not.toHaveBeenCalled();
      await waitFor(() => expect(screen.getByRole('textbox', { name: 'settings.perfOverlay.data.label' })).toHaveValue('GPU'));
    });

    it('offers only the modes the source allows and patches a change', async () => {
      await openModal();
      fireEvent.click(rowButton(/item\.gpu\.load/));
      let group = screen.getByRole('radiogroup', { name: 'settings.perfOverlay.data.displayAs' });
      expect(within(group).getAllByRole('radio')).toHaveLength(3);
      fireEvent.click(within(group).getByRole('radio', { name: 'settings.perfOverlay.mode.bar' }));
      await waitFor(() => expect(lastPatch().items![0]!.show).toBe('bar'));
      fireEvent.click(rowButton(/item\.frametime/));
      group = screen.getByRole('radiogroup', { name: 'settings.perfOverlay.data.displayAs' });
      expect(within(group).getAllByRole('radio').map(r => r.textContent)).toEqual(['settings.perfOverlay.mode.number', 'settings.perfOverlay.mode.graph']);
    });

    it('removes a row', async () => {
      await openModal();
      fireEvent.click(rowButton(/item\.gpu\.temp/));
      fireEvent.click(screen.getByRole('button', { name: 'settings.perfOverlay.data.remove' }));
      await waitFor(() => expect(lastPatch().items!.map(i => i.id)).toEqual(['i1', 'i3', 'i4']));
    });

    it('reorders the rows and sends the whole list', async () => {
      await openModal();
      fireEvent.click(screen.getByRole('button', { name: 'test-reverse' }));
      await waitFor(() => expect(lastPatch().items!.map(i => i.id)).toEqual(['i4', 'i3', 'i2', 'i1']));
    });

    it('gives a metric row one picker: Quick at its metric, then every hardware kind, with no type filter', async () => {
      await openModal({ items: [metricItem('i1', 'gpu.temp', 'GPU')] });
      fireEvent.click(rowButton(/gpu\.temp/));
      const picker = screen.getByTestId('sensor-picker');
      expect(picker).toHaveAttribute('data-category', 'quick');
      expect(picker).toHaveAttribute('data-sensor', 'm:gpu.temp');
      expect(picker).toHaveAttribute('data-categories', 'quick,gpu,motherboard,storage');
      expect(picker.getAttribute('data-options')).toContain('m:gpu.load');
      expect(picker).toHaveAttribute('data-disabled', 'false');
    });

    it('points a metric row at a sensor: the sensor is what the row shows, and the metric stays stored', async () => {
      await openModal({ items: [metricItem('i1', 'gpu.fan', 'GPU')] });
      fireEvent.click(rowButton(/gpu\.fan/));
      fireEvent.click(screen.getByRole('button', { name: 'pick-mb-fan' }));
      await waitFor(() => expect(lastPatch().items![0]).toEqual({ id: 'i1', label: 'GPU', metric: 'gpu.fan', sensor: 'mb/fan/3', show: 'number' }));
    });

    // Pins current behavior: the web keeps the stored mode and the service's normalization moves a mode the metric lacks to its default.
    it('moving a graph row to Quick commits its first metric, as the monitoring picker does, sending the stored mode', async () => {
      await openModal({ items: [metricItem('i1', 'gpu.temp', 'GPU', 'graph')] });
      fireEvent.click(rowButton(/gpu\.temp/));
      fireEvent.click(screen.getByRole('button', { name: 'pick-quick-first' }));
      await waitFor(() => expect(lastPatch().items![0]).toEqual({ id: 'i1', label: 'GPU', metric: 'fps', sensor: null, show: 'graph' }));
    });

    it('a Quick pick replaces the metric and clears a sensor override', async () => {
      await openModal({ items: [{ ...metricItem('i1', 'gpu.fan', 'GPU'), sensor: 'mb/fan/3' }] });
      fireEvent.click(rowButton(/System Fan 3/));
      const picker = screen.getByTestId('sensor-picker');
      expect(picker).toHaveAttribute('data-category', 'motherboard');
      expect(picker).toHaveAttribute('data-sensor', 'mb/fan/3');
      fireEvent.click(screen.getByRole('button', { name: 'pick-gpu-load' }));
      await waitFor(() => expect(lastPatch().items![0]).toEqual({ id: 'i1', label: 'GPU', metric: 'gpu.load', sensor: null, show: 'number' }));
    });

    it('shows a sensor row as the picker lists it, else the metric name', async () => {
      await openModal({ items: [{ ...metricItem('i1', 'gpu.fan', 'GPU'), sensor: 'mb/fan/3' }, metricItem('i2', 'gpu.temp', 'GPU')] });
      expect(rows()[0]).toHaveTextContent('System Fan 3 (Fan)');
      expect(rows()[0]).not.toHaveTextContent('item.gpu.fan');
      expect(rows()[1]).toHaveTextContent('item.gpu.temp');
    });

    it('shows a sensor row on the hardware kind that lists its sensor', async () => {
      await openModal({ items: [{ id: 'i1', label: 'CASE', sensor: 'mb/fan/3', show: 'number', color: null }] });
      fireEvent.click(rowButton(/System Fan 3|mb\/fan\/3/));
      const picker = screen.getByTestId('sensor-picker');
      expect(picker).toHaveAttribute('data-category', 'motherboard');
      expect(picker).toHaveAttribute('data-sensor', 'mb/fan/3');
    });

    it('ignores a picker choice the service has no sensor for', async () => {
      await openModal({ items: [metricItem('i1', 'gpu.fan', 'GPU')] });
      fireEvent.click(rowButton(/gpu\.fan/));
      fireEvent.click(screen.getByRole('button', { name: 'pick-unknown' }));
      expect(patchPerfOverlay).not.toHaveBeenCalled();
    });

    it('adds a row with one picker on Quick, and only creates the item once a source is picked', async () => {
      await openModal();
      fireEvent.click(screen.getByRole('button', { name: 'settings.perfOverlay.data.add' }));
      expect(patchPerfOverlay).not.toHaveBeenCalled();
      expect(screen.getAllByTestId('sensor-picker')).toHaveLength(1);
      expect(screen.getByTestId('sensor-picker')).toHaveAttribute('data-category', 'quick');
      expect(screen.getByTestId('sensor-picker')).toHaveAttribute('data-placeholder', 'settings.perfOverlay.data.pickSensor');
      fireEvent.click(screen.getByRole('button', { name: 'pick-mb-fan' }));
      await waitFor(() => expect(lastPatch().items!.at(-1)).toEqual({ id: 'i5', label: 'MB', sensor: 'mb/fan/3', show: 'number', color: null }));
      expect(await screen.findByRole('textbox', { name: 'settings.perfOverlay.data.label' })).toHaveValue('MB');
    });

    it('a category change in the add row only moves the picker, without making an item', async () => {
      await openModal();
      fireEvent.click(screen.getByRole('button', { name: 'settings.perfOverlay.data.add' }));
      fireEvent.click(screen.getByRole('button', { name: 'pick-other-category' }));
      expect(patchPerfOverlay).not.toHaveBeenCalled();
      await waitFor(() => expect(screen.getByTestId('sensor-picker')).toHaveAttribute('data-category', 'gpu'));
    });

    it('adds a Quick metric with its group label and the first allowed mode', async () => {
      await openModal();
      fireEvent.click(screen.getByRole('button', { name: 'settings.perfOverlay.data.add' }));
      fireEvent.click(screen.getByRole('button', { name: 'pick-gpu-load' }));
      await waitFor(() => expect(lastPatch().items!.at(-1)).toMatchObject({ metric: 'gpu.load', label: 'GPU', show: 'number' }));
    });

    it('cancels an added row with Remove, sending nothing', async () => {
      await openModal();
      fireEvent.click(screen.getByRole('button', { name: 'settings.perfOverlay.data.add' }));
      fireEvent.click(screen.getByRole('button', { name: 'settings.perfOverlay.data.remove' }));
      expect(patchPerfOverlay).not.toHaveBeenCalled();
      expect(screen.queryByTestId('sensor-picker')).toBeNull();
    });

    it('disables Add at the item cap', async () => {
      const many = Array.from({ length: 32 }, (_, n) => metricItem(`i${n + 1}`, 'gpu.load', 'GPU'));
      await openModal({ items: many });
      expect(screen.getByRole('button', { name: 'settings.perfOverlay.data.add' })).toBeDisabled();
    });

    it('keeps a row whose source is missing, dimmed, with a reason when opened', async () => {
      await openModal({ items: [metricItem('i1', 'cpu.power', 'CPU')] });
      const row = rows()[0]!;
      expect(row).toHaveAttribute('data-unavailable', 'true');
      fireEvent.click(rowButton(/cpu\.power/));
      expect(screen.getByText('settings.perfOverlay.item.unavailable')).toBeInTheDocument();
    });

    it('shows the color as a read-only dot on the row, and edits it in the options', async () => {
      await openModal({ items: [{ ...metricItem('i1', 'gpu.load', 'GPU'), color: '#112233' }] });
      expect(screen.queryByRole('button', { name: /colorFor/ })).toBeNull();
      fireEvent.click(rowButton(/item\.gpu\.load/));
      fireEvent.click(screen.getByRole('button', { name: /colorFor.*#112233/ }));
      fireEvent.click(await screen.findByRole('button', { name: 'settings.perfOverlay.item.colorReset' }));
      await waitFor(() => expect(lastPatch().items![0]!.color).toBeNull());
    });


    it('reports a full preset list with the cap message and a bad name with its own', async () => {
      await openModal();
      vi.mocked(savePerfOverlayPreset).mockResolvedValueOnce({ kind: 'cap' });
      fireEvent.click(screen.getByRole('button', { name: 'settings.perfOverlay.presets.createTitle' }));
      fireEvent.change(await screen.findByRole('textbox'), { target: { value: 'One' } });
      let buttons = screen.getAllByRole('button', { name: 'settings.perfOverlay.presets.save' });
      fireEvent.click(buttons[buttons.length - 1]!);
      expect(await screen.findByText('settings.perfOverlay.presets.capReached:20')).toBeInTheDocument();
      vi.mocked(savePerfOverlayPreset).mockResolvedValueOnce({ kind: 'badName' });
      fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Two' } });
      buttons = screen.getAllByRole('button', { name: 'settings.perfOverlay.presets.save' });
      fireEvent.click(buttons[buttons.length - 1]!);
      expect(await screen.findByText('settings.perfOverlay.presets.badName:40')).toBeInTheDocument();
    });

    it('says a renamed preset is gone, without retry advice, and refreshes the list', async () => {
      const dialog = await openModal();
      vi.mocked(renamePerfOverlayPreset).mockResolvedValueOnce({ kind: 'gone' });
      fireEvent.click(within(dialog).getByRole('button', { name: 'settings.perfOverlay.presets.renameNamed:My strip' }));
      fireEvent.change(await screen.findByRole('textbox'), { target: { value: 'Renamed' } });
      const buttons = screen.getAllByRole('button', { name: 'settings.perfOverlay.presets.rename' });
      const reads = vi.mocked(fetchPerfOverlay).mock.calls.length;
      fireEvent.click(buttons[buttons.length - 1]!);
      expect(await screen.findByText('settings.perfOverlay.presets.gone')).toBeInTheDocument();
      await waitFor(() => expect(vi.mocked(fetchPerfOverlay).mock.calls.length).toBeGreaterThan(reads));
    });

    it('keeps the delete confirm open with an error when the delete fails, and closes it when the preset is gone', async () => {
      const dialog = await openModal();
      vi.mocked(deletePerfOverlayPreset).mockResolvedValueOnce({ kind: 'failed' });
      fireEvent.click(within(dialog).getByRole('button', { name: 'settings.perfOverlay.presets.deleteNamed:My strip' }));
      let buttons = await screen.findAllByRole('button', { name: 'settings.perfOverlay.presets.delete' });
      fireEvent.click(buttons[buttons.length - 1]!);
      expect(await screen.findByText('settings.perfOverlay.presets.deleteFailed')).toBeInTheDocument();
      vi.mocked(deletePerfOverlayPreset).mockResolvedValueOnce({ kind: 'gone' });
      buttons = screen.getAllByRole('button', { name: 'settings.perfOverlay.presets.delete' });
      fireEvent.click(buttons[buttons.length - 1]!);
      await waitFor(() => expect(screen.queryByText('settings.perfOverlay.presets.deleteFailed')).toBeNull());
    });

    it('reads the service back once after a write settles', async () => {
      await openModal();
      const reads = vi.mocked(fetchPerfOverlay).mock.calls.length;
      fireEvent.click(screen.getByRole('switch', { name: /look\.outline/ }));
      await waitFor(() => expect(vi.mocked(fetchPerfOverlay).mock.calls.length).toBe(reads + 1));
    });

    it('reads the service back after a refused write', async () => {
      await openModal();
      vi.mocked(patchPerfOverlay).mockResolvedValueOnce(null);
      const reads = vi.mocked(fetchPerfOverlay).mock.calls.length;
      fireEvent.click(screen.getByRole('switch', { name: /look\.outline/ }));
      await waitFor(() => expect(vi.mocked(fetchPerfOverlay).mock.calls.length).toBeGreaterThan(reads));
    });

    it('moves focus into the color popover on open and back to the swatch on Escape', async () => {
      await openModal();
      const swatch = screen.getByRole('button', { name: /swatchLabel:settings\.perfOverlay\.look\.valueColor/ });
      fireEvent.click(swatch);
      const popover = await screen.findByRole('dialog', { name: /look\.valueColor/ });
      await waitFor(() => expect(popover.contains(document.activeElement)).toBe(true));
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
      await waitFor(() => expect(swatch).toHaveFocus());
      expect(screen.getByRole('dialog', { name: 'settings.perfOverlay.modal.title' })).toBeInTheDocument();
    });

    describe('editing lease', () => {
      afterEach(() => { vi.useRealTimers(); });

      it('takes the lease on open, renews it every five seconds and releases it on close', async () => {
        // Only the heartbeat timer is faked, so everything else keeps its real clock.
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
        await openModal();
        expect(setPerfOverlayEditing).toHaveBeenCalledWith(true, expect.any(String));
        vi.mocked(setPerfOverlayEditing).mockClear();
        await act(async () => { vi.advanceTimersByTime(5000); });
        expect(setPerfOverlayEditing).toHaveBeenCalledTimes(1);
        expect(setPerfOverlayEditing).toHaveBeenLastCalledWith(true, expect.any(String));
        await act(async () => { vi.advanceTimersByTime(10000); });
        expect(setPerfOverlayEditing).toHaveBeenCalledTimes(3);
        fireEvent.click(screen.getByRole('button', { name: 'app.window.close' }));
        await waitFor(() => expect(setPerfOverlayEditing).toHaveBeenLastCalledWith(false, expect.any(String)));
      });

      it('releases the lease, best effort, when the page is hidden', async () => {
        await openModal();
        vi.mocked(setPerfOverlayEditing).mockClear();
        fireEvent(window, new Event('pagehide'));
        expect(setPerfOverlayEditing).toHaveBeenCalledWith(false, expect.any(String), true);
      });

      it('releases the lease when the section goes away with the modal open', async () => {
        vi.mocked(fetchPerfOverlay).mockResolvedValue(stateOf());
        const { unmount } = render(<PerfOverlaySection serviceOnline platform="windows" />);
        fireEvent.click(await screen.findByRole('button', { name: 'settings.perfOverlay.customize.action' }));
        await screen.findByRole('dialog', { name: 'settings.perfOverlay.modal.title' });
        vi.mocked(setPerfOverlayEditing).mockClear();
        unmount();
        expect(setPerfOverlayEditing).toHaveBeenCalledWith(false, expect.any(String));
      });

      it('holds the editing lease without mutating mode when opening Customize in off or games mode', async () => {
        server = stateOf({ mode: 'off' });
        render(<PerfOverlaySection serviceOnline platform="windows" />);
        fireEvent.click(await screen.findByRole('button', { name: 'settings.perfOverlay.customize.action' }));
        await screen.findByRole('dialog', { name: 'settings.perfOverlay.modal.title' });
        expect(setPerfOverlayEditing).toHaveBeenCalledWith(true, expect.any(String));
        expect(patchPerfOverlay).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'app.window.close' }));
        await waitFor(() => expect(setPerfOverlayEditing).toHaveBeenLastCalledWith(false, expect.any(String)));
        expect(patchPerfOverlay).not.toHaveBeenCalled();
      });

      const setVisibility = (state: 'visible' | 'hidden') => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
        document.dispatchEvent(new Event('visibilitychange'));
      };

      it('releases the lease and stops the heartbeat when the page is hidden, and takes it back under a new id when visible', async () => {
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
        await openModal();
        const client = vi.mocked(setPerfOverlayEditing).mock.calls[0]![1];
        vi.mocked(setPerfOverlayEditing).mockClear();
        try {
          await act(async () => { setVisibility('hidden'); });
          expect(setPerfOverlayEditing).toHaveBeenCalledWith(false, client, true);
          vi.mocked(setPerfOverlayEditing).mockClear();
          await act(async () => { vi.advanceTimersByTime(20000); });
          expect(setPerfOverlayEditing).not.toHaveBeenCalled();
          await act(async () => { setVisibility('visible'); });
          const back = vi.mocked(setPerfOverlayEditing).mock.calls[0]!;
          expect(back[0]).toBe(true);
          // A quick return must not reuse the released id: its first heartbeat would count as a late one.
          expect(back[1]).not.toBe(client);
          vi.mocked(setPerfOverlayEditing).mockClear();
          await act(async () => { vi.advanceTimersByTime(5000); });
          expect(setPerfOverlayEditing).toHaveBeenCalledWith(true, back[1]);
        } finally {
          setVisibility('visible');
        }
      });

      it('names the holder with one id per open, and a new one the next time', async () => {
        await openModal();
        const first = vi.mocked(setPerfOverlayEditing).mock.calls.map(c => c[1]);
        expect(new Set(first).size).toBe(1);
        fireEvent.click(screen.getByRole('button', { name: 'app.window.close' }));
        await waitFor(() => expect(setPerfOverlayEditing).toHaveBeenLastCalledWith(false, first[0]));
        fireEvent.click(screen.getByRole('button', { name: 'settings.perfOverlay.customize.action' }));
        await waitFor(() => expect(vi.mocked(setPerfOverlayEditing).mock.calls.at(-1)![0]).toBe(true));
        expect(vi.mocked(setPerfOverlayEditing).mock.calls.at(-1)![1]).not.toBe(first[0]);
      });

      it('leaves an overlay that is already on alone', async () => {
        await openModal();
        expect(patchPerfOverlay).not.toHaveBeenCalled();
      });
    });

    describe('Look', () => {
      const openLook = (patch: Partial<PerfOverlayState> = {}) => openModal(patch);

      it('patches layout, outline, warning colors and graph size', async () => {
        await openLook();
        fireEvent.click(screen.getByRole('radio', { name: 'settings.perfOverlay.layout.strip' }));
        await waitFor(() => expect(patchPerfOverlay).toHaveBeenCalledWith({ layout: 'strip' }));
        fireEvent.click(screen.getByRole('switch', { name: /look\.outline/ }));
        await waitFor(() => expect(patchPerfOverlay).toHaveBeenCalledWith({ outline: false }));
        fireEvent.click(screen.getByRole('switch', { name: /look\.warning/ }));
        await waitFor(() => expect(patchPerfOverlay).toHaveBeenCalledWith({ thresholdColors: false }));
        fireEvent.click(screen.getByRole('radio', { name: 'settings.perfOverlay.graphSize.large' }));
        await waitFor(() => expect(patchPerfOverlay).toHaveBeenCalledWith({ graphSize: 'large' }));
      });

      it('has one backing plate row, an opacity slider, with no on/off switch and no color', async () => {
        await openLook({ plateOpacity: 0 });
        expect(screen.queryByRole('switch', { name: /plate\.label/ })).toBeNull();
        expect(screen.queryByRole('button', { name: /plateColor/ })).toBeNull();
        const slider = screen.getByRole('slider', { name: 'settings.perfOverlay.plate.label' });
        expect(slider).toHaveValue('0');
        fireEvent.change(slider, { target: { value: '60' } });
        fireEvent.keyUp(slider, { key: 'ArrowRight' });
        await waitFor(() => expect(patchPerfOverlay).toHaveBeenCalledWith({ plateOpacity: 60 }));
      });

      it('hides graph size when no item is a graph', async () => {
        await openLook({ items: [metricItem('i1', 'gpu.load', 'GPU')] });
        expect(screen.queryByText('settings.perfOverlay.look.graphSize')).toBeNull();
      });

      it('sends a size drag once, on release', async () => {
        await openLook();
        const slider = screen.getByRole('slider', { name: 'settings.perfOverlay.size.label' });
        fireEvent.change(slider, { target: { value: '140' } });
        fireEvent.change(slider, { target: { value: '150' } });
        expect(patchPerfOverlay).not.toHaveBeenCalled();
        fireEvent.keyUp(slider, { key: 'ArrowRight' });
        await waitFor(() => expect(patchPerfOverlay).toHaveBeenCalledTimes(1));
        expect(patchPerfOverlay).toHaveBeenCalledWith({ scalePercent: 150 });
      });

      it('patches a value color from the picker', async () => {
        await openLook();
        fireEvent.click(screen.getByRole('button', { name: /^settings\.perfOverlay\.color\.swatchLabel:settings\.perfOverlay\.look\.valueColor\|#FF9F0A$/ }));
        const swatches = await screen.findAllByRole('button', { name: /^#/i });
        fireEvent.click(swatches[1]!);
        await waitFor(() => expect(patchPerfOverlay).toHaveBeenCalledWith({ valueColor: expect.stringMatching(/^#[0-9A-F]{6}$/i) }));
      });
    });

    describe('Position', () => {
      const openPosition = (patch: Partial<PerfOverlayState> = {}) => openModal(patch);

      it('runs the offsets in percent, 0 to 100 in steps of one, with a line saying what 100% is', async () => {
        await openPosition({ offsetX: 40, offsetY: 7 });
        for (const [name, value] of [['offsetX', '40'], ['offsetY', '7']] as const) {
          const slider = screen.getByRole('slider', { name: `settings.perfOverlay.position.${name}` });
          expect(slider).toHaveAttribute('min', '0');
          expect(slider).toHaveAttribute('max', '100');
          expect(slider).toHaveAttribute('step', '1');
          expect(slider).toHaveValue(value);
        }
        expect(screen.getByText('40%')).toBeInTheDocument();
        expect(screen.getByText('7%')).toBeInTheDocument();
        expect(screen.getByText('settings.perfOverlay.position.offsetHint')).toBeInTheDocument();
      });

      it('lists Display first, then Anchor, then the offsets and Size', async () => {
        const dialog = await openPosition();
        const display = within(dialog).getByRole('button', { name: /display\.label/ });
        const anchor = within(dialog).getByRole('button', { name: 'settings.perfOverlay.position.anchor' });
        const offsetX = within(dialog).getByRole('slider', { name: 'settings.perfOverlay.position.offsetX' });
        const size = within(dialog).getByRole('slider', { name: 'settings.perfOverlay.size.label' });
        const before = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
        expect(before(display, anchor)).toBe(true);
        expect(before(anchor, offsetX)).toBe(true);
        expect(before(offsetX, size)).toBe(true);
      });

      it('has no visual map, only dropdowns and slider rows', async () => {
        await openPosition();
        expect(screen.queryByRole('radiogroup', { name: 'settings.perfOverlay.position.label' })).toBeNull();
        expect(screen.getByRole('button', { name: 'settings.perfOverlay.position.anchor' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /display\.label/ })).toBeInTheDocument();
        for (const name of ['offsetX', 'offsetY']) expect(screen.getByRole('slider', { name: `settings.perfOverlay.position.${name}` })).toBeInTheDocument();
      });

      it('puts Size in the Position container with the offsets, where its reset applies', async () => {
        await openPosition();
        const size = screen.getByRole('slider', { name: 'settings.perfOverlay.size.label' });
        const offset = screen.getByRole('slider', { name: 'settings.perfOverlay.position.offsetY' });
        const look = screen.getByRole('slider', { name: 'settings.perfOverlay.plate.label' });
        expect(size.closest('section')).toBe(offset.closest('section'));
        expect(size.closest('section')).not.toBe(look.closest('section'));
      });

      it('picks one of six anchors from a dropdown', async () => {
        await openPosition();
        fireEvent.click(screen.getByRole('button', { name: 'settings.perfOverlay.position.anchor' }));
        expect(await screen.findAllByRole('option')).toHaveLength(6);
        fireEvent.click(screen.getByRole('option', { name: 'settings.perfOverlay.position.bottomCenter' }));
        await waitFor(() => expect(patchPerfOverlay).toHaveBeenCalledWith({ corner: 'bottom-center' }));
      });

      it('disables the horizontal offset for a centered anchor only', async () => {
        await openPosition({ corner: 'top-center' });
        expect(screen.getByRole('slider', { name: 'settings.perfOverlay.position.offsetX' })).toBeDisabled();
        expect(screen.getByRole('slider', { name: 'settings.perfOverlay.position.offsetY' })).toBeEnabled();
        fireEvent.click(screen.getByRole('button', { name: 'settings.perfOverlay.position.anchor' }));
        fireEvent.click(await screen.findByRole('option', { name: 'settings.perfOverlay.position.topLeft' }));
        await waitFor(() => expect(screen.getByRole('slider', { name: 'settings.perfOverlay.position.offsetX' })).toBeEnabled());
      });

      it('keeps a drag in progress when the service answers mid-gesture, then sends it on release', async () => {
        await openPosition();
        const slider = screen.getByRole('slider', { name: 'settings.perfOverlay.position.offsetY' });
        fireEvent.change(slider, { target: { value: '90' } });
        await act(async () => { topic.cbs.prefs!(); });
        expect(screen.getByRole('slider', { name: 'settings.perfOverlay.position.offsetY' })).toHaveValue('90');
        expect(patchPerfOverlay).not.toHaveBeenCalled();
        fireEvent.keyUp(slider, { key: 'ArrowRight' });
        await waitFor(() => expect(patchPerfOverlay).toHaveBeenCalledWith({ offsetY: 90 }));
      });

      it('patches the display and sends an offset on release', async () => {
        await openPosition();
        fireEvent.click(screen.getByRole('button', { name: /display\.label/ }));
        fireEvent.click(await screen.findByRole('option', { name: /Side/ }));
        await waitFor(() => expect(patchPerfOverlay).toHaveBeenCalledWith({ displayId: 'disp-2' }));
        const slider = screen.getByRole('slider', { name: 'settings.perfOverlay.position.offsetX' });
        fireEvent.change(slider, { target: { value: '40' } });
        fireEvent.keyUp(slider, { key: 'ArrowRight' });
        await waitFor(() => expect(patchPerfOverlay).toHaveBeenCalledWith({ offsetX: 40 }));
      });

      it('shows the capture toggle only where supported', async () => {
        await openPosition();
        fireEvent.click(screen.getByRole('switch', { name: /hideFromCapture\.label/ }));
        await waitFor(() => expect(patchPerfOverlay).toHaveBeenCalledWith({ hideFromCapture: true }));
      });

      it('hides the capture toggle when capture exclusion is unsupported', async () => {
        await openPosition({ captureExclusionSupported: false });
        expect(screen.queryByText('settings.perfOverlay.hideFromCapture.label')).toBeNull();
      });
    });
  });
});
