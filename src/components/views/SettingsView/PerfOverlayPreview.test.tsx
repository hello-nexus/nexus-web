import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PerfOverlayPreview, PerfOverlayView } from './PerfOverlayPreview';
import { metricItem, PRESETS } from './perfOverlayFixtures';
import type { PerfOverlayLook } from '../../../api/perfOverlay';

const look = PRESETS[3]!.config;
const m = metricItem;

describe('PerfOverlayView', () => {
  it('draws the group label once per block', () => {
    render(<PerfOverlayView look={look} />);
    expect(screen.getAllByText('GPU')).toHaveLength(1);
    expect(screen.getAllByText('CPU')).toHaveLength(1);
  });

  it('shows a hotspot prefix, megabyte units and the frame graph without a sub-label when no bar is shown', () => {
    const l: PerfOverlayLook = { ...look, items: [m('a', 'gpu.hotspot', 'GPU'), m('b', 'frametime', 'FPS', 'graph')] };
    const { container } = render(<PerfOverlayView look={l} />);
    expect(screen.getByText('HOT')).toBeInTheDocument();
    expect(screen.queryByText('FRAME')).toBeNull();
    expect(container.querySelector('svg')).not.toBeNull();
  });

  it('labels bars and the frame graph once a bar is shown, and gives each core a track', () => {
    const l: PerfOverlayLook = { ...look, items: [m('a', 'gpu.vram', 'GPU', 'bar'), m('b', 'cpu.cores', 'CPU', 'bar'), m('c', 'frametime', 'FPS', 'graph')] };
    const { container } = render(<PerfOverlayView look={l} />);
    expect(screen.getByText('VRAM')).toBeInTheDocument();
    expect(screen.getByText('FRAME')).toBeInTheDocument();
    expect(screen.getByText('MB')).toBeInTheDocument();
    expect(container.querySelectorAll('[class*="cores"] i').length).toBeGreaterThan(4);
  });

  it('draws a user label as the line label', () => {
    const l: PerfOverlayLook = { ...look, items: [{ id: 'a', label: 'CASE', sensor: 'x', show: 'number', color: null }] };
    render(<PerfOverlayView look={l} />);
    expect(screen.getByText('CASE')).toBeInTheDocument();
  });

  it('strip: shows the frame time after the sparkline and a tag where the label changes', () => {
    const l: PerfOverlayLook = { ...look, layout: 'strip', items: [m('a', 'fps', 'FPS'), m('b', 'frametime', 'FPS', 'graph'), m('c', 'gpu.vram', 'VRAM')] };
    const { container } = render(<PerfOverlayView look={l} />);
    const svg = container.querySelector('svg')!;
    expect(svg.nextElementSibling?.textContent).toContain('6.9');
    expect(screen.getAllByText('FPS')).toHaveLength(1);
    expect(screen.getByText('VRAM')).toBeInTheDocument();
  });
});

describe('backing plate', () => {
  const overlayOf = (opacity: number) => {
    const { container } = render(<PerfOverlayView look={{ ...look, plateOpacity: opacity }} />);
    return container.firstElementChild as HTMLElement;
  };

  it('draws a plate only when the opacity is above zero', () => {
    expect(overlayOf(0).style.background).toBe('');
    expect(overlayOf(0)).toHaveAttribute('data-plate', 'false');
  });

  it('draws the fixed dark plate at the given opacity', () => {
    const el = overlayOf(60);
    expect(el).toHaveAttribute('data-plate', 'true');
    expect(el.style.background).toBe('rgba(0, 0, 0, 0.6)');
  });
});

describe('PerfOverlayPreview thumbnail', () => {
  it('draws the overlay inside a flat card box', () => {
    const { container } = render(<PerfOverlayPreview look={look} />);
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getAllByText('GPU')).toHaveLength(1);
  });
});
