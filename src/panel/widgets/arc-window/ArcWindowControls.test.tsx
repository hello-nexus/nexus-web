import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PanelWidget } from '../../types';
import { I18nProvider } from '../../../lib/i18n';
import en from '../../../locales/en.json';
import { ArcWindowControls } from './ArcWindowControls';

const widget = (config: PanelWidget['config'] = {}): PanelWidget => ({ id: 'w', type: 'arc-window', size: '2x4', col: 0, row: 0, position: 0, positionHorizontal: 0, isImmersive: false, config });

function renderControls(w: PanelWidget, onUpdate = vi.fn()) {
  render(
    <I18nProvider initialLanguage="en" initialTranslations={en}>
      <ArcWindowControls widget={w} onUpdate={onUpdate} />
    </I18nProvider>,
  );
  return onUpdate;
}

describe('ArcWindowControls', () => {
  it('keeps the controls behind a button that opens and closes them', () => {
    renderControls(widget());
    const button = screen.getByRole('button', { name: '3D view' });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('false');
  });

  it('offers every perspective control', () => {
    renderControls(widget());
    for (const label of ['Follow phone', 'Mount', 'Viewing distance', 'Curve angle', 'Window depth', 'Reset view']) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
  });

  it('puts the eye back with Reset view', () => {
    const onUpdate = renderControls(widget({ povX: 2, povY: 1, povDist: 20 }));
    fireEvent.click(screen.getByText('Reset view'));
    expect(onUpdate).toHaveBeenCalledWith({ povX: 0, povY: 0, povDist: 12 });
  });

  it('turns phone following off', () => {
    const onUpdate = renderControls(widget());
    fireEvent.click(screen.getByRole('switch'));
    expect(onUpdate).toHaveBeenCalledWith({ followPhone: false });
  });
});
