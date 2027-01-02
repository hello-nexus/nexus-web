import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StreamDeckSummary } from '../../../api/streamdeck';

vi.mock('../../../panel/widgets/deck/useDeckImage', () => ({ useDeckImage: (id?: string) => ({ url: id ? 'blob:bg' : null, isVideo: false }) }));
vi.mock('../../../panel/widgets/deck/resizeDeckImage', () => ({ resizeDeckImage: vi.fn(async () => new Blob(['jpg'])) }));
vi.mock('../../../api/deckImages', () => ({ uploadDeckImage: vi.fn(async () => 'bg-id') }));

import { resizeDeckImage } from '../../../panel/widgets/deck/resizeDeckImage';
import { uploadDeckImage } from '../../../api/deckImages';
import { StreamDeckDialScreenSection } from './StreamDeckDialScreenSection';

const { createObjectURL, revokeObjectURL } = URL;
beforeAll(() => {
  URL.createObjectURL = vi.fn(() => 'blob:picked');
  URL.revokeObjectURL = vi.fn();
});
afterAll(() => {
  URL.createObjectURL = createObjectURL;
  URL.revokeObjectURL = revokeObjectURL;
});
beforeEach(() => { vi.clearAllMocks(); });

const galleon = { width: 720, height: 384, kind: 'dialScreen' as const };
const deck = (over: Partial<StreamDeckSummary>): StreamDeckSummary => ({
  serial: 's', name: 'Deck', model: 'Galleon K100 SD', cols: 4, rows: 3, keyPixels: 160, connected: true, ...over,
} as StreamDeckSummary);

function renderSection(over: Partial<StreamDeckSummary>) {
  const handlers = { onBackgroundChange: vi.fn(), onBackgroundImageChange: vi.fn(async () => true), onSplitChange: vi.fn() };
  const utils = render(<StreamDeckDialScreenSection deck={deck(over)} {...handlers} />);
  return { ...utils, ...handlers };
}

describe('StreamDeckDialScreenSection', () => {
  it('is absent on a deck without a touch strip or dial screen', () => {
    const { container } = renderSection({ screen: null });
    expect(container).toBeEmptyDOMElement();
    renderSection({ screen: { width: 248, height: 58, kind: 'infoScreen' } });
    expect(screen.queryByText('devices.streamdeck.dialScreen.title')).not.toBeInTheDocument();
  });

  it('starts on the default and commits a picked color or a reset', () => {
    const { onBackgroundChange } = renderSection({ screen: galleon });
    expect(screen.getByText('devices.streamdeck.dialScreen.title')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'devices.streamdeck.dialScreen.backgroundDefault' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: '#581c87' }));
    expect(onBackgroundChange).toHaveBeenLastCalledWith('#581c87');
    fireEvent.click(screen.getByRole('button', { name: 'devices.streamdeck.dialScreen.backgroundDefault' }));
    expect(onBackgroundChange).toHaveBeenLastCalledWith('');
  });

  it('names the Stream Deck+ screen a touch strip and offers no split there', () => {
    renderSection({ screen: { width: 800, height: 100, kind: 'touchStrip' }, dialScreenBackground: '#581c87', dialScreenSplit: null });
    expect(screen.getByText('devices.streamdeck.dialScreen.touchStripTitle')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'devices.streamdeck.dialScreen.backgroundDefault' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByText('devices.streamdeck.dialScreen.split')).not.toBeInTheDocument();
  });

  it('shows the two-actions switch off on a Galleon and reports a change', () => {
    const { onSplitChange } = renderSection({ screen: galleon, dialScreenSplit: false });
    const toggle = screen.getByRole('switch', { name: 'devices.streamdeck.dialScreen.split' });
    expect(toggle).not.toBeChecked();
    fireEvent.click(toggle);
    expect(onSplitChange).toHaveBeenCalledWith(true);
  });

  it('crops a picked image to the screen shape, uploads it as a JPEG and reports its id', async () => {
    const { container, onBackgroundImageChange } = renderSection({ screen: galleon });
    expect(screen.queryByRole('button', { name: 'devices.streamdeck.dialScreen.imageRemove' })).not.toBeInTheDocument();
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['x'], 'photo.jpg', { type: 'image/jpeg' })] } });
    fireEvent.click(await screen.findByRole('button', { name: 'cropper.confirm' }));

    await waitFor(() => expect(onBackgroundImageChange).toHaveBeenCalledWith('bg-id'));
    expect(resizeDeckImage).toHaveBeenCalledWith('blob:picked', expect.anything(), false, { width: 720, height: 384, type: 'image/jpeg' });
    expect(uploadDeckImage).toHaveBeenCalled();
  });

  it('releases the picked image when the page closes while the crop dialog is open', async () => {
    const { container, unmount } = renderSection({ screen: galleon });
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['x'], 'photo.jpg', { type: 'image/jpeg' })] } });
    await screen.findByRole('button', { name: 'cropper.confirm' });
    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:picked');
  });

  async function uploadPicked(container: HTMLElement) {
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['x'], 'photo.jpg', { type: 'image/jpeg' })] } });
    fireEvent.click(await screen.findByRole('button', { name: 'cropper.confirm' }));
  }

  it('shows the upload alert when the service refuses the image, keeps it on a new pick and clears it after a good upload', async () => {
    const { container, onBackgroundImageChange } = renderSection({ screen: galleon });
    onBackgroundImageChange.mockResolvedValueOnce(false);
    await uploadPicked(container);
    expect(await screen.findByRole('alert')).toHaveTextContent('panel.iconPicker.uploadFailed');

    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['y'], 'other.jpg', { type: 'image/jpeg' })] } });
    expect(await screen.findByRole('button', { name: 'cropper.confirm' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'cropper.confirm' }));

    await waitFor(() => expect(onBackgroundImageChange).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });

  it('shows the upload alert without reporting an id when the upload itself fails', async () => {
    vi.mocked(uploadDeckImage).mockResolvedValueOnce(null);
    const { container, onBackgroundImageChange } = renderSection({ screen: galleon });
    await uploadPicked(container);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(onBackgroundImageChange).not.toHaveBeenCalled();
  });

  it('removes a set image', () => {
    const { onBackgroundImageChange } = renderSection({ screen: galleon, dialScreenBackgroundImage: 'bg-id' });
    expect(screen.getByRole('button', { name: 'devices.streamdeck.dialScreen.imageReplace' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'devices.streamdeck.dialScreen.imageRemove' }));
    expect(onBackgroundImageChange).toHaveBeenCalledWith('');
  });
});
