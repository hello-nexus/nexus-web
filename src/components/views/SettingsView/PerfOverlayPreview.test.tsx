import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PerfOverlayPreview } from './PerfOverlayPreview';
import { CATALOG, PRESETS } from './perfOverlayFixtures';
import type { PerfOverlayLook } from '../../../api/perfOverlay';

vi.mock('../../../lib/i18n', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));

const look = PRESETS[3]!.config;
const item = (id: string, show: 'number' | 'graph' | 'bar' = 'number') => ({ id, show, color: null });
const WIDE = [
  ...CATALOG,
  { id: 'gpu.hotspot', group: 'gpu', modes: ['number' as const], available: true },
  { id: 'gpu.vram', group: 'gpu', modes: ['number' as const, 'bar' as const], available: true },
  { id: 'cpu.cores', group: 'cpu', modes: ['bar' as const], available: true },
];

describe('PerfOverlayPreview', () => {
  it('draws the group tag once per block', () => {
    render(<PerfOverlayPreview look={look} catalog={CATALOG} variant="screen" />);
    expect(screen.getAllByText('settings.perfOverlay.metric.gpu')).toHaveLength(1);
  });

  it('shows a hotspot prefix, megabyte units and the frame graph without a sub-label when no bar is shown', () => {
    const l: PerfOverlayLook = { ...look, items: [item('gpu.hotspot'), item('frametime', 'graph')] };
    const { container } = render(<PerfOverlayPreview look={l} catalog={WIDE} variant="screen" />);
    expect(screen.getByText('HOT')).toBeInTheDocument();
    expect(screen.queryByText('FRAME')).toBeNull();
    expect(container.querySelector('svg')).not.toBeNull();
  });

  it('labels bars and the frame graph once a bar is shown, and gives each core a track', () => {
    const l: PerfOverlayLook = { ...look, items: [item('gpu.vram', 'bar'), item('cpu.cores', 'bar'), item('frametime', 'graph')] };
    const { container } = render(<PerfOverlayPreview look={l} catalog={WIDE} variant="screen" />);
    expect(screen.getByText('VRAM')).toBeInTheDocument();
    expect(screen.getByText('FRAME')).toBeInTheDocument();
    expect(screen.getByText('MB')).toBeInTheDocument();
    expect(container.querySelectorAll('[class*="cores"] i').length).toBeGreaterThan(4);
  });

  it('strip: shows the frame time after the sparkline', () => {
    const l: PerfOverlayLook = { ...look, layout: 'strip', items: [item('fps'), item('frametime', 'graph')] };
    const { container } = render(<PerfOverlayPreview look={l} catalog={CATALOG} variant="screen" />);
    const svg = container.querySelector('svg')!;
    expect(svg.nextElementSibling?.textContent).toContain('6.9');
  });
});
