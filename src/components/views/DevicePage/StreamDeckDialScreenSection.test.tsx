import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { StreamDeckSummary } from '../../../api/streamdeck';
import { StreamDeckDialScreenSection } from './StreamDeckDialScreenSection';

const deck = (over: Partial<StreamDeckSummary>): StreamDeckSummary => ({
  serial: 's', name: 'Deck', model: 'Galleon K100 SD', productId: 0x2b18, cols: 4, rows: 3, keyPixels: 160, connected: true, ...over,
} as StreamDeckSummary);

describe('StreamDeckDialScreenSection', () => {
  it('is absent on a deck without a touch strip or dial screen', () => {
    const { container } = render(<StreamDeckDialScreenSection deck={deck({ screen: null })} onBackgroundChange={() => {}} />);
    expect(container).toBeEmptyDOMElement();
    render(<StreamDeckDialScreenSection deck={deck({ screen: { width: 248, height: 58, kind: 'infoScreen' } })} onBackgroundChange={() => {}} />);
    expect(screen.queryByText('devices.streamdeck.dialScreen.title')).not.toBeInTheDocument();
  });

  it('starts on the default and commits a picked color or a reset', () => {
    const onChange = vi.fn();
    render(<StreamDeckDialScreenSection deck={deck({ screen: { width: 720, height: 384, kind: 'dialScreen' } })} onBackgroundChange={onChange} />);
    expect(screen.getByText('devices.streamdeck.dialScreen.title')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'devices.streamdeck.dialScreen.backgroundDefault' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: '#581c87' }));
    expect(onChange).toHaveBeenLastCalledWith('#581c87');
    fireEvent.click(screen.getByRole('button', { name: 'devices.streamdeck.dialScreen.backgroundDefault' }));
    expect(onChange).toHaveBeenLastCalledWith('');
  });

  it('names the Stream Deck+ screen a touch strip', () => {
    render(<StreamDeckDialScreenSection deck={deck({ screen: { width: 800, height: 100, kind: 'touchStrip' }, dialScreenBackground: '#581c87' })} onBackgroundChange={() => {}} />);
    expect(screen.getByText('devices.streamdeck.dialScreen.touchStripTitle')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'devices.streamdeck.dialScreen.backgroundDefault' })).toHaveAttribute('aria-pressed', 'false');
  });
});
