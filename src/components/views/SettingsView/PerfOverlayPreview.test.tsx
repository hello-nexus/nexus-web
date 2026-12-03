import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PerfOverlayPreview } from './PerfOverlayPreview';
import { CATALOG, PRESETS } from './perfOverlayFixtures';

vi.mock('../../../lib/i18n', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));

const look = PRESETS[3]!.config;

describe('PerfOverlayPreview', () => {
  it('moves the overlay inward by the scaled offsets from its anchored edges', () => {
    render(<PerfOverlayPreview look={look} catalog={CATALOG} variant="screen" corner="top-left" offsetX={100} offsetY={50} />);
    const overlay = screen.getByRole('img').firstElementChild as HTMLElement;
    expect(overlay.style.marginLeft).toBe('42px');
    expect(overlay.style.marginTop).toBe('27px');
    expect(overlay.style.marginRight).toBe('');
  });

  it('anchors a bottom-right overlay with margins on those edges', () => {
    render(<PerfOverlayPreview look={look} catalog={CATALOG} variant="screen" corner="bottom-right" offsetX={0} offsetY={0} />);
    const overlay = screen.getByRole('img').firstElementChild as HTMLElement;
    expect(overlay.style.marginRight).toBe('12px');
    expect(overlay.style.marginBottom).toBe('12px');
  });

  it('draws the group tag once per block', () => {
    render(<PerfOverlayPreview look={look} catalog={CATALOG} variant="screen" />);
    expect(screen.getAllByText('settings.perfOverlay.metric.gpu')).toHaveLength(1);
  });
});
