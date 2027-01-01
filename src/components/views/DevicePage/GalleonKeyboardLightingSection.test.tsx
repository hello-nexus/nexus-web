import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { LightingDevice } from '../../../api/lighting';

vi.mock('../../../lib/i18n', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
const h = vi.hoisted(() => ({
  fetch: vi.fn(),
  save: vi.fn(),
  push: vi.fn(),
  preview: vi.fn(),
  saveStill: vi.fn(),
  topic: undefined as undefined | ((d: unknown) => void),
}));
vi.mock('../../../api/lighting', () => ({
  fetchLightingDevices: () => h.fetch(),
  setLightingDeviceSaveToDevice: (id: string, enabled: boolean) => h.save(id, enabled),
  previewGalleonStill: (id: string) => h.preview(id),
  saveGalleonStill: (id: string, token: string) => h.saveStill(id, token),
}));
vi.mock('../../../hooks/useMultiplexSocket', () => ({
  useTopicCallback: (_t: string, _e: boolean, cb: (d: unknown) => void) => { h.topic = cb; },
}));
vi.mock('../../../hooks/useStreamDecks', () => ({ useStreamDecks: () => ({ decks: [{ serial: 'S1', displayName: 'Corsair Galleon' }] }) }));
vi.mock('../../common/Toast/Toast', () => ({ useToast: () => ({ push: h.push }) }));

import { GalleonKeyboardLightingSection } from './GalleonKeyboardLightingSection';

const PREVIEW = {
  token: 't1',
  colors: ['#ff0000', '#0000ff'],
  keys: [{ u: 0, v: 0, live: '#fe0101', saved: '#ff0000' }, { u: 1, v: 1, live: '#0000fe', saved: '#0000ff' }],
};

const animatedKb = (over: Partial<LightingDevice> = {}) =>
  kb({ savedToDevice: true, savedToDeviceReason: 'animated', saveStillSupported: true, ...over });

const kb = (over: Partial<LightingDevice> = {}) => ({ id: 'k', deviceId: 'corsair-galleon:S1', saveToDeviceSupported: true, ...over }) as LightingDevice;

beforeEach(() => {
  h.fetch.mockReset();
  h.save.mockReset();
  h.push.mockReset();
  h.preview.mockReset();
  h.saveStill.mockReset();
  h.preview.mockResolvedValue(PREVIEW);
  h.saveStill.mockResolvedValue({});
  h.save.mockResolvedValue({ error: false, msg: '' });
});

describe('GalleonKeyboardLightingSection', () => {
  it('renders nothing when no keyboard card can save colors', async () => {
    h.fetch.mockResolvedValue({ devices: [{ id: 'z', deviceId: 'other' }] });
    const { container } = render(<GalleonKeyboardLightingSection serial="S1" />);
    await waitFor(() => expect(h.fetch).toHaveBeenCalled());
    expect(container.innerHTML).toBe('');
  });

  it('renders no wrapper when it has nothing to show', async () => {
    h.fetch.mockResolvedValue({ devices: [] });
    const { container } = render(<GalleonKeyboardLightingSection serial="S1" className="wrap" />);
    await waitFor(() => expect(h.fetch).toHaveBeenCalled());
    expect(container.innerHTML).toBe('');
  });

  it('shows the toggle reflecting the card and posts the card deviceId on press', async () => {
    h.fetch.mockResolvedValue({ devices: [kb()] });
    render(<GalleonKeyboardLightingSection serial="S1" />);
    const toggle = await screen.findByRole('switch', { name: /saveColors\.label/ });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(toggle);
    await waitFor(() => expect(h.save).toHaveBeenCalledWith('corsair-galleon:S1', true));
  });

  it('shows on state from the service and posts enabled false when switched off', async () => {
    h.fetch.mockResolvedValue({ devices: [kb({ savedToDevice: true })] });
    render(<GalleonKeyboardLightingSection serial="S1" />);
    const toggle = await screen.findByRole('switch', { name: /saveColors\.label/ });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(toggle);
    await waitFor(() => expect(h.save).toHaveBeenCalledWith('corsair-galleon:S1', false));
  });

  it('shows the reason line while saving is on but blocked', async () => {
    h.fetch.mockResolvedValue({ devices: [kb({ savedToDevice: true, savedToDeviceReason: 'write-failed' })] });
    render(<GalleonKeyboardLightingSection serial="S1" />);
    expect(await screen.findByText('devices.galleon.saveColors.reason.writeFailed')).toBeTruthy();
  });

  it('explains that an animated effect is not saved while the toggle stays on', async () => {
    h.fetch.mockResolvedValue({ devices: [kb({ savedToDevice: true, savedToDeviceReason: 'animated' })] });
    render(<GalleonKeyboardLightingSection serial="S1" />);
    const toggle = await screen.findByRole('switch', { name: /saveColors\.label/ });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText('devices.galleon.saveColors.reason.animated')).toBeTruthy();
  });

  it('shows no reason line when the service reports none', async () => {
    h.fetch.mockResolvedValue({ devices: [kb({ savedToDevice: true })] });
    render(<GalleonKeyboardLightingSection serial="S1" />);
    await screen.findByRole('switch', { name: /saveColors\.label/ });
    expect(screen.queryByText(/saveColors\.reason/)).toBeNull();
  });

  it('rolls back and toasts when the service refuses', async () => {
    h.fetch.mockResolvedValue({ devices: [kb()] });
    h.save.mockResolvedValue({ error: true, msg: 'no' });
    render(<GalleonKeyboardLightingSection serial="S1" />);
    const toggle = await screen.findByRole('switch', { name: /saveColors\.label/ });
    fireEvent.click(toggle);
    await waitFor(() => expect(h.push).toHaveBeenCalled());
    await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('false'));
  });

  it('shows the optimistic value while the write is pending, then reverts on failure', async () => {
    h.fetch.mockResolvedValue({ devices: [kb()] });
    let finish: (v: unknown) => void = () => {};
    h.save.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    render(<GalleonKeyboardLightingSection serial="S1" />);
    const toggle = await screen.findByRole('switch', { name: /saveColors\.label/ });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('true'));
    finish({ error: true, msg: 'no' });
    await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('false'));
    expect(h.push).toHaveBeenCalledTimes(1);
  });

  it('wraps itself in the given class only while it renders', async () => {
    h.fetch.mockResolvedValue({ devices: [kb()] });
    const { container } = render(<GalleonKeyboardLightingSection serial="S1" className="wrap" />);
    await screen.findByRole('switch');
    expect(container.querySelector('.wrap')).not.toBeNull();
  });

  it('refetches on a lighting signal', async () => {
    h.fetch.mockResolvedValue({ devices: [kb()] });
    render(<GalleonKeyboardLightingSection serial="S1" />);
    await screen.findByRole('switch');
    h.fetch.mockResolvedValue({ devices: [kb({ savedToDevice: true })] });
    h.topic?.({});
    await waitFor(() => expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('true'));
  });
  it('offers a still only while an animated effect plays with saving on', async () => {
    h.fetch.mockResolvedValue({ devices: [animatedKb()] });
    render(<GalleonKeyboardLightingSection serial="S1" />);
    expect(await screen.findByRole('button', { name: 'devices.galleon.saveStill.button' })).toBeTruthy();
    expect(screen.queryByText('devices.galleon.saveColors.reason.animated')).toBeNull();
  });

  it('offers no still with static colors, with saving off, or on a card without still support', async () => {
    for (const card of [kb({ savedToDevice: true, saveStillSupported: true }), kb({ saveStillSupported: true, savedToDeviceReason: 'animated' }), kb({ savedToDevice: true, savedToDeviceReason: 'animated' })]) {
      h.fetch.mockResolvedValue({ devices: [card] });
      const { unmount } = render(<GalleonKeyboardLightingSection serial="S1" />);
      await screen.findByRole('switch');
      expect(screen.queryByRole('button', { name: 'devices.galleon.saveStill.button' })).toBeNull();
      unmount();
    }
  });

  it('previews the still, writes nothing on Cancel, and writes the previewed token once on Save', async () => {
    h.fetch.mockResolvedValue({ devices: [animatedKb()] });
    render(<GalleonKeyboardLightingSection serial="S1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'devices.galleon.saveStill.button' }));
    await waitFor(() => expect(h.preview).toHaveBeenCalledWith('corsair-galleon:S1'));
    expect(await screen.findByText('devices.galleon.saveStill.title')).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: 'confirm.cancel' }));
    await waitFor(() => expect(screen.queryByText('devices.galleon.saveStill.title')).toBeNull());
    expect(h.saveStill).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'devices.galleon.saveStill.button' }));
    const save = await screen.findByRole('button', { name: 'devices.galleon.saveStill.confirm' });
    fireEvent.click(save);
    fireEvent.click(save);
    await waitFor(() => expect(h.push).toHaveBeenCalledWith({ title: 'devices.galleon.saveStill.done' }));
    expect(h.saveStill).toHaveBeenCalledTimes(1);
    expect(h.saveStill).toHaveBeenCalledWith('corsair-galleon:S1', 't1');
    expect(screen.queryByText('devices.galleon.saveStill.title')).toBeNull();
  });

  it('locks the dialog while the write runs and keeps it open with the reason when the write fails', async () => {
    h.fetch.mockResolvedValue({ devices: [animatedKb()] });
    let finish: (v: unknown) => void = () => {};
    h.saveStill.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    render(<GalleonKeyboardLightingSection serial="S1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'devices.galleon.saveStill.button' }));
    fireEvent.click(await screen.findByRole('button', { name: 'devices.galleon.saveStill.confirm' }));

    const saving = await screen.findByRole('button', { name: 'devices.saving' });
    expect((saving as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'confirm.cancel' }) as HTMLButtonElement).disabled).toBe(true);

    finish({ error: 'write-failed' });
    expect(await screen.findByText('devices.galleon.saveStill.error.writeFailed')).toBeTruthy();
    expect(screen.getByText('devices.galleon.saveStill.title')).toBeTruthy();
    expect(h.push).not.toHaveBeenCalled();
  });

  it('toasts the reason when there is nothing to capture and opens no dialog', async () => {
    h.fetch.mockResolvedValue({ devices: [animatedKb()] });
    h.preview.mockResolvedValue({ error: 'blackout' });
    render(<GalleonKeyboardLightingSection serial="S1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'devices.galleon.saveStill.button' }));
    await waitFor(() => expect(h.push).toHaveBeenCalledWith({ title: 'devices.galleon.saveStill.error.blackout' }));
    expect(screen.queryByText('devices.galleon.saveStill.title')).toBeNull();
  });

  it('says so when the keyboard already holds the still', async () => {
    h.fetch.mockResolvedValue({ devices: [animatedKb()] });
    h.saveStill.mockResolvedValue({ unchanged: true });
    render(<GalleonKeyboardLightingSection serial="S1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'devices.galleon.saveStill.button' }));
    fireEvent.click(await screen.findByRole('button', { name: 'devices.galleon.saveStill.confirm' }));
    await waitFor(() => expect(h.push).toHaveBeenCalledWith({ title: 'devices.galleon.saveStill.unchanged' }));
  });
  it('closes the dialog and toasts the reason when the effect stopped before the write', async () => {
    h.fetch.mockResolvedValue({ devices: [animatedKb()] });
    h.saveStill.mockResolvedValue({ error: 'not-live' });
    render(<GalleonKeyboardLightingSection serial="S1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'devices.galleon.saveStill.button' }));
    fireEvent.click(await screen.findByRole('button', { name: 'devices.galleon.saveStill.confirm' }));
    await waitFor(() => expect(h.push).toHaveBeenCalledWith({ title: 'devices.galleon.saveStill.error.notLive' }));
    expect(screen.queryByText('devices.galleon.saveStill.title')).toBeNull();
  });

  it('closes the preview when the effect turns static meanwhile', async () => {
    h.fetch.mockResolvedValue({ devices: [animatedKb()] });
    render(<GalleonKeyboardLightingSection serial="S1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'devices.galleon.saveStill.button' }));
    expect(await screen.findByText('devices.galleon.saveStill.title')).toBeTruthy();

    h.fetch.mockResolvedValue({ devices: [kb({ savedToDevice: true, saveStillSupported: true })] });
    h.topic?.({});
    await waitFor(() => expect(screen.queryByText('devices.galleon.saveStill.title')).toBeNull());
    expect(h.saveStill).not.toHaveBeenCalled();
  });
});
