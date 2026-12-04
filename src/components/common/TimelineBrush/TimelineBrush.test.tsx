import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import { TimelineBrush } from './TimelineBrush';

// jsdom has no layout/pointer-capture engine. A 1200px box with the
// component's own 100px label lane on each side gives an exactly 1000px
// track over a [0, 100_000]ms domain - a clean 100ms/px scale for
// deterministic drag math (every clientX below is the pre-shift 0-1000
// track position plus the 100px left lane), matching the cooling
// CurveEditor's stubSvgGeometry approach.
const LANE = 100;

function stubGeometry() {
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => true);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0, y: 0, left: 0, top: 0, right: 1200, bottom: 40, width: 1200, height: 40,
    toJSON: () => ({}),
  } as DOMRect);
}

const DOMAIN_START = 0;
const DOMAIN_END = 100_000;
const ariaValueText = (from: number, to: number) => `${from}-${to}`;

function renderBrush(onChange: (from: number, to: number, phase: 'drag' | 'end') => void, over: Partial<{ from: number; to: number; minWindowMs: number }> = {}) {
  return render(
    <TimelineBrush
      domainStart={DOMAIN_START}
      domainEnd={DOMAIN_END}
      from={over.from ?? 20_000}
      to={over.to ?? 40_000}
      onChange={onChange}
      minWindowMs={over.minWindowMs ?? 1_000}
      ariaLabel="Time range"
      ariaValueText={ariaValueText}
    />,
  );
}

describe('TimelineBrush', () => {
  beforeEach(() => {
    stubGeometry();
  });

  it('exposes a slider role with aria-valuemin/max/now/text', () => {
    const { getByRole } = renderBrush(() => {});
    const el = getByRole('slider');
    expect(el).toHaveAttribute('aria-valuemin', String(DOMAIN_START));
    expect(el).toHaveAttribute('aria-valuemax', String(DOMAIN_END));
    expect(el).toHaveAttribute('aria-valuenow', '40000');
    expect(el).toHaveAttribute('aria-valuetext', '20000-40000');
    expect(el).toHaveAttribute('tabindex', '0');
  });

  it('dragging the box (window interior) pans, reporting drag then end', () => {
    const onChange = vi.fn();
    const { getByRole } = renderBrush(onChange);
    const el = getByRole('slider');

    // window spans [20_000, 40_000]ms -> [200, 400]px at 100ms/px, offset by the LANE.
    fireEvent.pointerDown(el, { pointerId: 1, clientX: LANE + 300 });
    fireEvent.pointerMove(el, { pointerId: 1, clientX: LANE + 350 });
    expect(onChange).toHaveBeenLastCalledWith(25_000, 45_000, 'drag');

    fireEvent.pointerUp(el, { pointerId: 1, clientX: LANE + 350 });
    expect(onChange).toHaveBeenLastCalledWith(25_000, 45_000, 'end');
  });

  it('commits the window the user released, not a late prop echo from mid-drag', () => {
    const onChange = vi.fn();
    const props = { domainStart: DOMAIN_START, domainEnd: DOMAIN_END, onChange, minWindowMs: 1_000, ariaLabel: 'Time range', ariaValueText };
    const { getByRole, rerender } = render(<TimelineBrush {...props} from={20_000} to={40_000} />);
    const el = getByRole('slider');
    fireEvent.pointerDown(el, { pointerId: 1, clientX: LANE + 300 });
    fireEvent.pointerMove(el, { pointerId: 1, clientX: LANE + 350 });
    fireEvent.pointerMove(el, { pointerId: 1, clientX: LANE + 400 });
    // The worker echoes the first report while the pointer is still down.
    rerender(<TimelineBrush {...props} from={25_000} to={45_000} />);
    fireEvent.pointerUp(el, { pointerId: 1, clientX: LANE + 400 });
    expect(onChange).toHaveBeenLastCalledWith(30_000, 50_000, 'end');
  });

  it('dragging the left edge resizes from, clamped to the domain start', () => {
    const onChange = vi.fn();
    const { getByRole } = renderBrush(onChange);
    const el = getByRole('slider');

    fireEvent.pointerDown(el, { pointerId: 1, clientX: LANE + 200 });
    fireEvent.pointerMove(el, { pointerId: 1, clientX: LANE + 150 });
    expect(onChange).toHaveBeenLastCalledWith(15_000, 40_000, 'drag');

    fireEvent.pointerMove(el, { pointerId: 1, clientX: LANE - 500 });
    expect(onChange).toHaveBeenLastCalledWith(0, 40_000, 'drag');
  });

  it('dragging the right edge within snap tolerance of the domain end snaps to it exactly', () => {
    const onChange = vi.fn();
    const { getByRole } = renderBrush(onChange);
    const el = getByRole('slider');

    // toPx=400 (track-local); domainEndPx=1000; moving to 995px is within the 6px snap zone.
    fireEvent.pointerDown(el, { pointerId: 1, clientX: LANE + 400 });
    fireEvent.pointerMove(el, { pointerId: 1, clientX: LANE + 995 });
    expect(onChange).toHaveBeenLastCalledWith(20_000, DOMAIN_END, 'drag');
  });

  it('dragging the right edge short of the snap zone does not snap', () => {
    const onChange = vi.fn();
    const { getByRole } = renderBrush(onChange);
    const el = getByRole('slider');

    fireEvent.pointerDown(el, { pointerId: 1, clientX: LANE + 400 });
    fireEvent.pointerMove(el, { pointerId: 1, clientX: LANE + 900 });
    expect(onChange).toHaveBeenLastCalledWith(20_000, 90_000, 'drag');
  });

  it('resize clamps to the minimum window width', () => {
    const onChange = vi.fn();
    // Narrow starting window so a left-edge drag past `to` hits the floor.
    const { getByRole } = renderBrush(onChange, { from: 20_000, to: 21_000, minWindowMs: 1_000 });
    const el = getByRole('slider');

    fireEvent.pointerDown(el, { pointerId: 1, clientX: LANE + 200 });
    fireEvent.pointerMove(el, { pointerId: 1, clientX: LANE + 205 });
    expect(onChange).toHaveBeenLastCalledWith(20_000, 21_000, 'drag');
  });

  it('a resize gesture at min width is a clean no-op when it would shrink further, in both directions', () => {
    const onChange = vi.fn();
    const { getByRole } = renderBrush(onChange, { from: 20_000, to: 21_000, minWindowMs: 1_000 });
    const el = getByRole('slider');

    // Grab the left edge and drag it right (shrinking) - clamps to a no-op.
    fireEvent.pointerDown(el, { pointerId: 1, clientX: LANE + 200 });
    fireEvent.pointerMove(el, { pointerId: 1, clientX: LANE + 209 });
    expect(onChange).toHaveBeenLastCalledWith(20_000, 21_000, 'drag');
    fireEvent.pointerUp(el, { pointerId: 1, clientX: LANE + 209 });

    // Grab the right edge (a 10px-wide window at 100ms/px is exactly the
    // combined edge tolerance, so both zones overlap here) and drag it left
    // (shrinking) - also clamps to a no-op, not a silent left-edge resize.
    fireEvent.pointerDown(el, { pointerId: 2, clientX: LANE + 210 });
    fireEvent.pointerMove(el, { pointerId: 2, clientX: LANE + 201 });
    expect(onChange).toHaveBeenLastCalledWith(20_000, 21_000, 'drag');
  });

  it('the right edge is independently grabbable and resizable at min width, not swallowed by the left edge\'s own tie-break', () => {
    const onChange = vi.fn();
    const { getByRole } = renderBrush(onChange, { from: 20_000, to: 21_000, minWindowMs: 1_000 });
    const el = getByRole('slider');

    // clientX exactly at the `to` edge - within tolerance of BOTH edges at
    // this width, but nearer `to`, so it must grab the right edge.
    fireEvent.pointerDown(el, { pointerId: 1, clientX: LANE + 210 });
    fireEvent.pointerMove(el, { pointerId: 1, clientX: LANE + 230 });
    // `from` stays put and `to` widens - if the left edge had been grabbed
    // instead, `from` would have moved (or clamped to a no-op) and `to`
    // would never change.
    expect(onChange).toHaveBeenLastCalledWith(20_000, 23_000, 'drag');
  });

  it('clicking the track outside the window recenters on the clicked point immediately', () => {
    const onChange = vi.fn();
    const { getByRole } = renderBrush(onChange);
    const el = getByRole('slider');

    // window width 20_000ms; clicking at track-local 700px (70_000ms) recenters to [60_000, 80_000].
    fireEvent.pointerDown(el, { pointerId: 1, clientX: LANE + 700 });
    expect(onChange).toHaveBeenLastCalledWith(60_000, 80_000, 'drag');

    fireEvent.pointerUp(el, { pointerId: 1, clientX: LANE + 700 });
    expect(onChange).toHaveBeenLastCalledWith(60_000, 80_000, 'end');
  });

  describe('edge labels', () => {
    it('renders no labels when formatEdgeLabels is omitted (backwards compatible)', () => {
      const { container } = renderBrush(() => {});
      expect(container.querySelector('[class*="edgeLabel"]')).toBeNull();
    });

    it('renders the block\'s own domainStart/domainEnd, not the selected window', () => {
      const { container, getByText } = render(
        <TimelineBrush
          domainStart={DOMAIN_START}
          domainEnd={DOMAIN_END}
          from={20_000}
          to={40_000}
          onChange={() => {}}
          minWindowMs={1_000}
          ariaLabel="Time range"
          ariaValueText={ariaValueText}
          formatEdgeLabels={(start, end) => [{ time: `s${start}` }, { time: `e${end}` }]}
        />,
      );
      expect(getByText(`s${DOMAIN_START}`)).toBeInTheDocument();
      expect(getByText(`e${DOMAIN_END}`)).toBeInTheDocument();
      expect(container.querySelectorAll('[class*="edgeLabel"]').length).toBe(2);
    });

    it('stacks a day badge above the time when a label carries one, and renders none when it does not', () => {
      const { container, getByText } = render(
        <TimelineBrush
          domainStart={DOMAIN_START}
          domainEnd={DOMAIN_END}
          from={20_000}
          to={40_000}
          onChange={() => {}}
          minWindowMs={1_000}
          ariaLabel="Time range"
          ariaValueText={ariaValueText}
          formatEdgeLabels={() => [{ day: 'Jul 30', time: '23:58:00' }, { time: '00:03:00' }]}
        />,
      );
      const day = getByText('Jul 30');
      expect(day.className).toMatch(/edgeDay/);
      expect(getByText('23:58:00').className).toMatch(/edgeTime/);
      expect(container.querySelectorAll('[class*="edgeDay"]').length).toBe(1);
    });
  });

  describe('silhouette gap rendering', () => {
    it('splits the silhouette fill into independent subpaths across a data gap instead of lerping across it', () => {
      const { container } = render(
        <TimelineBrush
          domainStart={DOMAIN_START}
          domainEnd={DOMAIN_END}
          from={20_000}
          to={40_000}
          onChange={() => {}}
          minWindowMs={1_000}
          ariaLabel="Time range"
          ariaValueText={ariaValueText}
          silhouette={[
            { t: 0, v: 10 }, { t: 1_000, v: 20 }, { t: 2_000, v: 15 },
            { t: 90_000, v: 80 }, { t: 91_000, v: 70 },
          ]}
        />,
      );
      const path = container.querySelector('[class*="silhouette"]')!;
      const d = path.getAttribute('d')!;
      expect(d.match(/M/g)?.length).toBe(2);
    });
  });

  describe('resize cursor affordance', () => {
    it('shows ew-resize on the root when the pointer hovers an edge, before any click', () => {
      const { getByRole } = renderBrush(() => {});
      const el = getByRole('slider');

      // window [20_000, 40_000]ms -> [200, 400]px at 100ms/px, offset by the LANE.
      fireEvent.pointerMove(el, { pointerId: 1, clientX: LANE + 200 });
      expect(el).toHaveStyle({ cursor: 'ew-resize' });
    });

    it('does not show ew-resize when hovering the box interior or the track', () => {
      const { getByRole } = renderBrush(() => {});
      const el = getByRole('slider');

      fireEvent.pointerMove(el, { pointerId: 1, clientX: LANE + 300 });
      expect(el.style.cursor).not.toBe('ew-resize');

      fireEvent.pointerMove(el, { pointerId: 1, clientX: LANE + 700 });
      expect(el.style.cursor).not.toBe('ew-resize');
    });

    it('clears the hover cursor on pointer leave', () => {
      const { getByRole } = renderBrush(() => {});
      const el = getByRole('slider');

      fireEvent.pointerMove(el, { pointerId: 1, clientX: LANE + 200 });
      expect(el).toHaveStyle({ cursor: 'ew-resize' });
      fireEvent.pointerLeave(el);
      expect(el.style.cursor).not.toBe('ew-resize');
    });

    it('keeps ew-resize for the whole gesture while actively resizing an edge, even once the pointer drifts off the exact edge pixel', () => {
      const { getByRole } = renderBrush(() => {});
      const el = getByRole('slider');

      fireEvent.pointerDown(el, { pointerId: 1, clientX: LANE + 200 });
      expect(el).toHaveStyle({ cursor: 'ew-resize' });
      fireEvent.pointerMove(el, { pointerId: 1, clientX: LANE + 260 });
      expect(el).toHaveStyle({ cursor: 'ew-resize' });
    });

    it('does not show ew-resize while panning (dragging the box interior)', () => {
      const { getByRole } = renderBrush(() => {});
      const el = getByRole('slider');

      fireEvent.pointerDown(el, { pointerId: 1, clientX: LANE + 300 });
      expect(el.style.cursor).not.toBe('ew-resize');
    });
  });

  describe('rounding', () => {
    it('rounds the draggable window box corners to match the track block\'s own outer radius (10px, --radius)', () => {
      const { container } = renderBrush(() => {});
      const windowRect = container.querySelector('[class*="window"]')!;
      expect(Number(windowRect.getAttribute('rx'))).toBe(10);
      expect(Number(windowRect.getAttribute('ry'))).toBe(10);
    });
  });

  describe('window box shape (item R5-3: no vertical edge bars)', () => {
    it('renders the window as the single rounded rect, with no separate edge-bar elements', () => {
      const { container } = renderBrush(() => {});
      expect(container.querySelectorAll('[class*="window"]').length).toBe(1);
      // Only the track and the window box rects - no extra vertical bars at
      // the window's left/right edges.
      expect(container.querySelectorAll('svg rect').length).toBe(2);
    });

    it('still resizes via the left/right edge zones with no drawn edge element to grab', () => {
      const onChange = vi.fn();
      const { getByRole } = renderBrush(onChange);
      const el = getByRole('slider');

      fireEvent.pointerDown(el, { pointerId: 1, clientX: LANE + 400 });
      fireEvent.pointerMove(el, { pointerId: 1, clientX: LANE + 500 });
      expect(onChange).toHaveBeenLastCalledWith(20_000, 50_000, 'drag');
    });
  });

  describe('keyboard', () => {
    it('ArrowRight pans forward by 10% of the window', () => {
      const onChange = vi.fn();
      const { getByRole } = renderBrush(onChange);
      fireEvent.keyDown(getByRole('slider'), { key: 'ArrowRight' });
      expect(onChange).toHaveBeenCalledWith(22_000, 42_000, 'end');
    });

    it('ArrowLeft pans backward by 10% of the window', () => {
      const onChange = vi.fn();
      const { getByRole } = renderBrush(onChange);
      fireEvent.keyDown(getByRole('slider'), { key: 'ArrowLeft' });
      expect(onChange).toHaveBeenCalledWith(18_000, 38_000, 'end');
    });

    it('Shift+ArrowRight widens the window, keeping the right edge anchored', () => {
      const onChange = vi.fn();
      const { getByRole } = renderBrush(onChange);
      fireEvent.keyDown(getByRole('slider'), { key: 'ArrowRight', shiftKey: true });
      expect(onChange).toHaveBeenCalledWith(18_000, 40_000, 'end');
    });

    it('Shift+ArrowLeft narrows the window, keeping the right edge anchored', () => {
      const onChange = vi.fn();
      const { getByRole } = renderBrush(onChange);
      fireEvent.keyDown(getByRole('slider'), { key: 'ArrowLeft', shiftKey: true });
      expect(onChange).toHaveBeenCalledWith(22_000, 40_000, 'end');
    });

    it('Home jumps the window to the oldest part of the domain', () => {
      const onChange = vi.fn();
      const { getByRole } = renderBrush(onChange);
      fireEvent.keyDown(getByRole('slider'), { key: 'Home' });
      expect(onChange).toHaveBeenCalledWith(0, 20_000, 'end');
    });

    it('End jumps the window to touch the live domain edge (re-follows)', () => {
      const onChange = vi.fn();
      const { getByRole } = renderBrush(onChange);
      fireEvent.keyDown(getByRole('slider'), { key: 'End' });
      expect(onChange).toHaveBeenCalledWith(80_000, DOMAIN_END, 'end');
    });
  });

  describe('wheel zoom', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });

    it('zooms out around the cursor, reporting drag immediately then end once the gesture settles', () => {
      const onChange = vi.fn();
      const { getByRole } = renderBrush(onChange);
      const el = getByRole('slider');

      // window [20_000, 40_000]ms -> [200, 400]px at 100ms/px, offset by LANE;
      // wheel at track-local 300px (30_000ms - the window's own center).
      fireEvent.wheel(el, { clientX: LANE + 300, deltaY: 100 });
      expect(onChange).toHaveBeenLastCalledWith(expect.any(Number), expect.any(Number), 'drag');
      const [dragFrom, dragTo] = onChange.mock.calls[onChange.mock.calls.length - 1];
      expect(dragTo - dragFrom).toBeGreaterThan(20_000);

      expect(onChange).not.toHaveBeenLastCalledWith(expect.anything(), expect.anything(), 'end');
      vi.advanceTimersByTime(300);
      expect(onChange).toHaveBeenLastCalledWith(dragFrom, dragTo, 'end');
    });

    it('zooms in when scrolling the other way', () => {
      const onChange = vi.fn();
      const { getByRole } = renderBrush(onChange);
      const el = getByRole('slider');

      fireEvent.wheel(el, { clientX: LANE + 300, deltaY: -100 });
      const [f, t] = onChange.mock.calls[onChange.mock.calls.length - 1];
      expect(t - f).toBeLessThan(20_000);
    });

    it('clamps to the minimum window width - a window already at the floor does not shrink further', () => {
      const onChange = vi.fn();
      const { getByRole } = renderBrush(onChange, { from: 20_000, to: 21_000, minWindowMs: 1_000 });
      const el = getByRole('slider');

      // window [20_000, 21_000]ms -> [200, 210]px, centered at 205px.
      fireEvent.wheel(el, { clientX: LANE + 205, deltaY: -100_000 });
      const [f, t] = onChange.mock.calls[onChange.mock.calls.length - 1];
      expect(t - f).toBe(1_000);
      expect(f).toBe(20_000);
      expect(t).toBe(21_000);
    });

    it('clamps to the domain bounds - an aggressive zoom-out cannot exceed the strip\'s own span', () => {
      const onChange = vi.fn();
      const { getByRole } = renderBrush(onChange, { from: 10_000, to: 90_000 });
      const el = getByRole('slider');

      fireEvent.wheel(el, { clientX: LANE + 500, deltaY: 100_000 });
      const [f, t] = onChange.mock.calls[onChange.mock.calls.length - 1];
      expect(f).toBe(DOMAIN_START);
      expect(t).toBe(DOMAIN_END);
    });

    it('coalesces a burst of wheel events into a single settled end report', () => {
      const onChange = vi.fn();
      const { getByRole } = renderBrush(onChange);
      const el = getByRole('slider');

      fireEvent.wheel(el, { clientX: LANE + 300, deltaY: 100 });
      vi.advanceTimersByTime(100);
      fireEvent.wheel(el, { clientX: LANE + 300, deltaY: 100 });
      vi.advanceTimersByTime(100);
      const endCallsSoFar = onChange.mock.calls.filter(c => c[2] === 'end').length;
      expect(endCallsSoFar).toBe(0);

      vi.advanceTimersByTime(300);
      const endCalls = onChange.mock.calls.filter(c => c[2] === 'end');
      expect(endCalls.length).toBe(1);
    });
  });
});
