import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PerfOverlaySection } from './PerfOverlaySection';
import {
  deletePerfOverlayPreset, resetPerfOverlayPreset, fetchPerfOverlay, patchPerfOverlay, renamePerfOverlayPreset, savePerfOverlayPreset,
  setPerfOverlayEditing, type PerfOverlayState,
} from '../../../api/perfOverlay';
import { CATALOG, stateOf } from './perfOverlayFixtures';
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
  resetPerfOverlayPreset: vi.fn(),
  setPerfOverlayEditing: vi.fn(),
  renamePerfOverlayPreset: vi.fn(),
  deletePerfOverlayPreset: vi.fn(),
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

const itemToggle = (id: string) => screen.getByRole('switch', { name: `settings.perfOverlay.item.toggle:settings.perfOverlay.item.${id}` });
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
    vi.mocked(resetPerfOverlayPreset).mockResolvedValue({ kind: 'ok', state: stateOf() });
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

  it('shows only the on/off toggle and a Customize button, and posts enabled', async () => {
    server = stateOf({ enabled: false });
    render(<PerfOverlaySection serviceOnline platform="windows" />);
    const master = await screen.findByRole('switch', { name: /settings.perfOverlay.master.label/ });
    expect(screen.getByRole('button', { name: 'settings.perfOverlay.customize.action' })).toBeInTheDocument();
    expect(screen.queryByText('settings.perfOverlay.position.label')).toBeNull();
    expect(screen.queryByText('settings.perfOverlay.size.label')).toBeNull();
    fireEvent.click(master);
    await waitFor(() => expect(patchPerfOverlay).toHaveBeenCalledWith({ enabled: true }));
  });

  it('follows an external enabled change via the prefs topic', async () => {
    server = stateOf({ enabled: false });
    render(<PerfOverlaySection serviceOnline platform="windows" />);
    expect(await screen.findByRole('switch', { name: /settings.perfOverlay.master.label/ })).not.toBeChecked();
    server = stateOf({ enabled: true });
    await act(async () => { topic.cbs.prefs!(); });
    await waitFor(() => expect(screen.getByRole('switch', { name: /settings.perfOverlay.master.label/ })).toBeChecked());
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
        expect(within(dialog).getByRole('button', { name: new RegExp(`settings\\.perfOverlay\\.preset\\.${id}$`) })).toBeInTheDocument();
      }
      expect(within(dialog).getByRole('button', { name: 'My strip' })).toBeInTheDocument();
    });

    it('highlights the selected preset and applies another on click', async () => {
      const dialog = await openModal();
      expect(within(dialog).getByRole('button', { name: /preset\.standard$/ })).toHaveAttribute('aria-pressed', 'true');
      fireEvent.click(within(dialog).getByRole('button', { name: /preset\.strip$/ }));
      await waitFor(() => expect(patchPerfOverlay).toHaveBeenCalledWith({ preset: 'strip' }));
      await waitFor(() => expect(within(dialog).getByRole('button', { name: /preset\.strip$/ })).toHaveAttribute('aria-pressed', 'true'));
    });

    const customizedPresets = () => stateOf().presets.map(p => (p.id === 'standard' ? { ...p, customized: true } : p));

    it('shows no Edited badge', async () => {
      const dialog = await openModal({ presets: customizedPresets() });
      expect(within(dialog).queryByText(/edited/i)).toBeNull();
    });

    it('offers Reset to defaults for a built-in, disabled until it is customized', async () => {
      const dialog = await openModal();
      expect(within(dialog).getByRole('button', { name: 'settings.perfOverlay.presets.resetDefaults' })).toBeDisabled();
    });

    it('asks first, then resets the selected customized built-in and applies the answer', async () => {
      const dialog = await openModal({ presets: customizedPresets() });
      fireEvent.click(within(dialog).getByRole('button', { name: 'settings.perfOverlay.presets.resetDefaults' }));
      expect(resetPerfOverlayPreset).not.toHaveBeenCalled();
      const buttons = await screen.findAllByRole('button', { name: 'settings.perfOverlay.presets.resetDefaults' });
      fireEvent.click(buttons[buttons.length - 1]!);
      await waitFor(() => expect(resetPerfOverlayPreset).toHaveBeenCalledWith('standard'));
    });

    it('cancelling the reset confirm sends nothing', async () => {
      const dialog = await openModal({ presets: customizedPresets() });
      fireEvent.click(within(dialog).getByRole('button', { name: 'settings.perfOverlay.presets.resetDefaults' }));
      fireEvent.click(await screen.findByRole('button', { name: 'confirm.cancel' }));
      expect(resetPerfOverlayPreset).not.toHaveBeenCalled();
    });

    it('keeps the reset confirm open with an error when the reset fails', async () => {
      const dialog = await openModal({ presets: customizedPresets() });
      vi.mocked(resetPerfOverlayPreset).mockResolvedValueOnce({ kind: 'failed' });
      fireEvent.click(within(dialog).getByRole('button', { name: 'settings.perfOverlay.presets.resetDefaults' }));
      const buttons = await screen.findAllByRole('button', { name: 'settings.perfOverlay.presets.resetDefaults' });
      fireEvent.click(buttons[buttons.length - 1]!);
      expect(await screen.findByText('settings.perfOverlay.presets.resetFailed')).toBeInTheDocument();
    });

    it('hides Reset to defaults for a saved preset, which keeps rename and delete', async () => {
      const dialog = await openModal({ preset: 'u-1' });
      expect(within(dialog).queryByRole('button', { name: 'settings.perfOverlay.presets.resetDefaults' })).toBeNull();
      expect(within(dialog).getByRole('button', { name: 'settings.perfOverlay.presets.renameNamed:My strip' })).toBeInTheDocument();
    });

    it('has no Custom card, even for a stored custom preset id', async () => {
      const dialog = await openModal({ preset: 'custom' });
      expect(within(dialog).queryByText('settings.perfOverlay.preset.custom')).toBeNull();
    });

    it('sends a look edit as a plain patch, with nothing about a modified state', async () => {
      await openModal();
      fireEvent.click(screen.getByRole('tab', { name: /tab\.look/ }));
      fireEvent.click(await screen.findByRole('switch', { name: /look\.outline/ }));
      await waitFor(() => expect(patchPerfOverlay).toHaveBeenCalledWith({ outline: false }));
    });

    it('saves the current look as a new preset', async () => {
      await openModal();
      fireEvent.click(screen.getAllByRole('button', { name: 'settings.perfOverlay.presets.save' })[0]!);
      const input = await screen.findByRole('textbox');
      fireEvent.change(input, { target: { value: '  Night run ' } });
      const buttons = screen.getAllByRole('button', { name: 'settings.perfOverlay.presets.save' });
      fireEvent.click(buttons[buttons.length - 1]!);
      await waitFor(() => expect(savePerfOverlayPreset).toHaveBeenCalledWith('Night run'));
    });

    it('refuses a name a saved preset already has, without writing', async () => {
      await openModal();
      fireEvent.click(screen.getAllByRole('button', { name: 'settings.perfOverlay.presets.save' })[0]!);
      fireEvent.change(await screen.findByRole('textbox'), { target: { value: 'my strip' } });
      expect(await screen.findByText('settings.perfOverlay.presets.duplicateName')).toBeInTheDocument();
      expect(savePerfOverlayPreset).not.toHaveBeenCalled();
    });

    it('renames a saved preset and offers no rename or delete on a built-in', async () => {
      const dialog = await openModal();
      expect(within(dialog).getAllByRole('button', { name: /presets\.renameNamed/ })).toHaveLength(1);
      fireEvent.click(within(dialog).getByRole('button', { name: 'settings.perfOverlay.presets.renameNamed:My strip' }));
      const input = await screen.findByRole('textbox');
      expect(input).toHaveValue('My strip');
      fireEvent.change(input, { target: { value: 'Renamed' } });
      const buttons = screen.getAllByRole('button', { name: 'settings.perfOverlay.presets.rename' });
      fireEvent.click(buttons[buttons.length - 1]!);
      await waitFor(() => expect(renamePerfOverlayPreset).toHaveBeenCalledWith('u-1', 'Renamed'));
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

    it('lists every catalog item in one list, with no separate on-screen or add lists', async () => {
      const dialog = await openModal();
      expect(within(dialog).queryByText('settings.perfOverlay.data.shown')).toBeNull();
      expect(within(dialog).getAllByRole('switch', { name: /item\.toggle/ })).toHaveLength(CATALOG.length);
      expect(within(dialog).getAllByRole('listitem')).toHaveLength(CATALOG.length);
    });

    it('turns a metric on and off in place without moving it', async () => {
      await openModal();
      expect(itemToggle('fps')).not.toBeChecked();
      fireEvent.click(itemToggle('fps'));
      await waitFor(() => expect(patchPerfOverlay).toHaveBeenCalled());
      const items = lastPatch().items!;
      expect(items.find(i => i.id === 'fps')!.on).toBe(true);
      expect(items.map(i => i.id)).toEqual(server.items.map(i => i.id));
      fireEvent.click(itemToggle('gpu.temp'));
      await waitFor(() => expect(lastPatch().items!.find(i => i.id === 'gpu.temp')!.on).toBe(false));
    });

    it('reorders the whole list and sends every item', async () => {
      await openModal();
      const before = server.items.map(i => i.id);
      fireEvent.click(screen.getByRole('button', { name: 'test-reverse' }));
      await waitFor(() => expect(lastPatch().items!.map(i => i.id)).toEqual([...before].reverse()));
      expect(lastPatch().items).toHaveLength(CATALOG.length);
    });

    it('offers only the allowed modes per item and patches a mode change', async () => {
      await openModal();
      const group = screen.getByRole('radiogroup', { name: 'settings.perfOverlay.mode.label:settings.perfOverlay.item.gpu.load' });
      expect(within(group).getAllByRole('radio')).toHaveLength(3);
      fireEvent.click(within(group).getByRole('radio', { name: 'settings.perfOverlay.mode.bar' }));
      await waitFor(() => expect(lastPatch().items!.find(i => i.id === 'gpu.load')).toEqual({ id: 'gpu.load', show: 'bar', color: null, on: true }));
      expect(screen.queryByRole('radiogroup', { name: /mode\.label:settings\.perfOverlay\.item\.gpu\.fan/ })).toBeNull();
    });

    it('keeps an unavailable metric visible, dimmed, with a reason and no way to turn it on', async () => {
      await openModal();
      const toggle = itemToggle('gpu.fan');
      expect(toggle).toBeDisabled();
      expect(toggle.closest('[data-unavailable]')).toHaveAttribute('data-unavailable', 'true');
      expect(screen.getByText('settings.perfOverlay.item.unavailable')).toBeInTheDocument();
    });

    it('patches a per-item color and clears it', async () => {
      await openModal({ items: [{ id: 'gpu.load', show: 'number', color: '#112233', on: true }] });
      fireEvent.click(screen.getByRole('button', { name: /^settings\.perfOverlay\.color\.swatchLabel:settings\.perfOverlay\.item\.colorFor:settings\.perfOverlay\.item\.gpu\.load\|#112233$/ }));
      fireEvent.click(await screen.findByRole('button', { name: 'settings.perfOverlay.item.colorReset' }));
      await waitFor(() => expect(lastPatch().items![0]!.color).toBeNull());
    });

    it('reports a full preset list with the cap message and a bad name with its own', async () => {
      await openModal();
      vi.mocked(savePerfOverlayPreset).mockResolvedValueOnce({ kind: 'cap' });
      fireEvent.click(screen.getAllByRole('button', { name: 'settings.perfOverlay.presets.save' })[0]!);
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
      fireEvent.click(itemToggle('fps'));
      await waitFor(() => expect(vi.mocked(fetchPerfOverlay).mock.calls.length).toBe(reads + 1));
    });

    it('reads the service back after a refused write', async () => {
      await openModal();
      vi.mocked(patchPerfOverlay).mockResolvedValueOnce(null);
      const reads = vi.mocked(fetchPerfOverlay).mock.calls.length;
      fireEvent.click(itemToggle('fps'));
      await waitFor(() => expect(vi.mocked(fetchPerfOverlay).mock.calls.length).toBeGreaterThan(reads));
    });

    it('moves focus into the color popover on open and back to the swatch on Escape', async () => {
      await openModal();
      const swatch = screen.getByRole('button', { name: /swatchLabel:settings\.perfOverlay\.item\.colorFor:settings\.perfOverlay\.item\.gpu\.load/ });
      fireEvent.click(swatch);
      const popover = await screen.findByRole('dialog', { name: /item\.colorFor/ });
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

      it('turns the overlay on when opening Customize finds it off, and leaves it on after closing', async () => {
        server = stateOf({ enabled: false });
        render(<PerfOverlaySection serviceOnline platform="windows" />);
        fireEvent.click(await screen.findByRole('button', { name: 'settings.perfOverlay.customize.action' }));
        await waitFor(() => expect(patchPerfOverlay).toHaveBeenCalledWith({ enabled: true }));
        expect(screen.getByRole('switch', { name: /settings.perfOverlay.master.label/ })).toBeChecked();
        fireEvent.click(screen.getByRole('button', { name: 'app.window.close' }));
        await waitFor(() => expect(setPerfOverlayEditing).toHaveBeenLastCalledWith(false, expect.any(String)));
        expect(patchPerfOverlay).not.toHaveBeenCalledWith({ enabled: false });
      });

      const setVisibility = (state: 'visible' | 'hidden') => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
        document.dispatchEvent(new Event('visibilitychange'));
      };

      it('releases the lease and stops the heartbeat when the page is hidden, and takes it back when visible', async () => {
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
          expect(setPerfOverlayEditing).toHaveBeenCalledWith(true, client);
          vi.mocked(setPerfOverlayEditing).mockClear();
          await act(async () => { vi.advanceTimersByTime(5000); });
          expect(setPerfOverlayEditing).toHaveBeenCalledWith(true, client);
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
      const openLook = async (patch: Partial<PerfOverlayState> = {}) => {
        const dialog = await openModal(patch);
        fireEvent.click(within(dialog).getByRole('tab', { name: /tab\.look/ }));
        return dialog;
      };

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

      it('shows the background opacity and color only while the background is on', async () => {
        await openLook();
        expect(screen.queryByRole('slider', { name: /plateOpacity/ })).toBeNull();
        fireEvent.click(screen.getByRole('switch', { name: /plate\.label/ }));
        await waitFor(() => expect(patchPerfOverlay).toHaveBeenCalledWith({ plate: true }));
        expect(await screen.findByRole('slider', { name: /plateOpacity/ })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /look\.plateColor/ })).toBeInTheDocument();
      });

      it('hides graph size when no item is a graph', async () => {
        await openLook({ items: [{ id: 'gpu.load', show: 'number', color: null, on: true }] });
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
      const openPosition = async (patch: Partial<PerfOverlayState> = {}) => {
        const dialog = await openModal(patch);
        fireEvent.click(within(dialog).getByRole('tab', { name: /position\.label/ }));
        return dialog;
      };

      it('draws the overlay on the map and moves it with a draft offset before anything is sent', async () => {
        await openPosition({ corner: 'bottom-right' });
        const map = screen.getByRole('radiogroup', { name: 'settings.perfOverlay.position.label' });
        const overlay = map.firstElementChild as HTMLElement;
        expect(overlay.style.right).toBe('0px');
        const slider = screen.getByRole('slider', { name: 'settings.perfOverlay.position.offsetX' });
        fireEvent.change(slider, { target: { value: '100' } });
        await waitFor(() => expect(parseFloat((map.firstElementChild as HTMLElement).style.right)).toBeCloseTo(100 * (330 / 1920), 5));
        expect(patchPerfOverlay).not.toHaveBeenCalled();
      });

      it('moves the anchor with the arrow keys and keeps one tab stop', async () => {
        await openPosition();
        const radios = screen.getAllByRole('radio', { name: /settings\.perfOverlay\.position\.(top|bottom)(Left|Center|Right)$/ });
        expect(radios.filter(r => r.getAttribute('tabindex') === '0')).toHaveLength(1);
        fireEvent.keyDown(screen.getByRole('radio', { name: 'settings.perfOverlay.position.topLeft' }), { key: 'ArrowRight' });
        await waitFor(() => expect(patchPerfOverlay).toHaveBeenCalledWith({ corner: 'top-center' }));
        fireEvent.keyDown(screen.getByRole('radio', { name: 'settings.perfOverlay.position.topCenter' }), { key: 'ArrowDown' });
        await waitFor(() => expect(patchPerfOverlay).toHaveBeenCalledWith({ corner: 'bottom-center' }));
      });

      it('disables the horizontal offset for a centered anchor only', async () => {
        await openPosition({ corner: 'top-center' });
        expect(screen.getByRole('slider', { name: 'settings.perfOverlay.position.offsetX' })).toBeDisabled();
        expect(screen.getByRole('slider', { name: 'settings.perfOverlay.position.offsetY' })).toBeEnabled();
        fireEvent.click(screen.getByRole('radio', { name: 'settings.perfOverlay.position.topLeft' }));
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

      it('picks one of six anchors', async () => {
        await openPosition();
        expect(screen.getAllByRole('radio', { name: /settings\.perfOverlay\.position\.(top|bottom)(Left|Center|Right)$/ })).toHaveLength(6);
        expect(screen.getByRole('radio', { name: 'settings.perfOverlay.position.topLeft' })).toHaveAttribute('aria-checked', 'true');
        fireEvent.click(screen.getByRole('radio', { name: 'settings.perfOverlay.position.bottomCenter' }));
        await waitFor(() => expect(patchPerfOverlay).toHaveBeenCalledWith({ corner: 'bottom-center' }));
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
