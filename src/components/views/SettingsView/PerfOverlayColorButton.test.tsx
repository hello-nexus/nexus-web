import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PerfOverlayColorButton } from './PerfOverlayColorButton';
import { PerfOverlayDrafts } from './perfOverlayDrafts';

vi.mock('../../../lib/i18n', () => ({ useTranslation: () => ({ t: (k: string, v?: Record<string, string>) => (v ? `${k}:${Object.values(v).join('|')}` : k) }) }));

// The wheel's drag cannot run in jsdom: a stand-in reports a preview and a commit.
vi.mock('../../common/ColorPickerWithPresets/ColorPickerWithPresets', () => ({
  ColorPickerWithPresets: ({ onPreview, onCommit }: { onPreview: (h: string) => void; onCommit: (h: string) => void }) => (
    <div>
      <button type="button" onClick={() => onPreview('#123456')}>drag</button>
      <button type="button" onClick={() => onCommit('#654321')}>release</button>
    </div>
  ),
}));

describe('PerfOverlayColorButton', () => {
  const setup = () => {
    const store = new PerfOverlayDrafts();
    const onCommit = vi.fn();
    render(<PerfOverlayColorButton value="#FF0000" store={store} draftKey="valueColor" ariaLabel="Value" onCommit={onCommit} />);
    fireEvent.click(screen.getByRole('button', { name: /swatchLabel/ }));
    return { store, onCommit };
  };

  it('follows a drag on the swatch and in the store, and writes only on release', async () => {
    const { store, onCommit } = setup();
    fireEvent.click(await screen.findByRole('button', { name: 'drag' }));
    expect(store.getSnapshot()).toEqual({ valueColor: '#123456' });
    expect(screen.getByRole('button', { name: /swatchLabel:Value\|#123456/ })).toBeInTheDocument();
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'release' }));
    expect(onCommit).toHaveBeenCalledWith('#654321');
    expect(store.getSnapshot()).toEqual({});
  });

  it('drops a drag that never released when the control goes away', async () => {
    const store = new PerfOverlayDrafts();
    const { unmount } = render(<PerfOverlayColorButton value="#FF0000" store={store} draftKey="labelColor" ariaLabel="Label" onCommit={vi.fn()} />);
    act(() => store.set('labelColor', '#00FF00'));
    unmount();
    expect(store.getSnapshot()).toEqual({});
  });

  it('drops an unsaved drag when the popover closes without a release', async () => {
    const { store, onCommit } = setup();
    fireEvent.click(await screen.findByRole('button', { name: 'drag' }));
    expect(store.getSnapshot()).toEqual({ valueColor: '#123456' });
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() => expect(store.getSnapshot()).toEqual({}));
    expect(onCommit).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /swatchLabel:Value\|#FF0000/ })).toBeInTheDocument();
  });
});
