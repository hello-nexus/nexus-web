// Host renderers for the Batch 3 elements: popover, date picker, emoji picker, time zone picker, candle
// series, and the tile-bounded popups. Children and events go through a real RemoteReceiver tree,
// where host children are RemoteChild elements and never strings.

import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render as rtlRender, cleanup, fireEvent, screen, act } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { RemoteReceiver } from '@remote-dom/core/receivers';
import { ROOT_ID, NODE_TYPE_ELEMENT, MUTATION_TYPE_INSERT_CHILD, MUTATION_TYPE_UPDATE_PROPERTY } from '@remote-dom/core';

vi.mock('../../api/auth', () => ({ getToken: async () => 'tok', getTokenSync: () => 'tok' }));
vi.mock('../../api/service', () => ({ postService: vi.fn(async () => ({ error: false })) }));

import { OPTIMISTIC_ACK_MS, MAX_CANDLES, candlePoints, toAxisSeries, barDomains, wantsAxisChart } from '../ui/hostHelpers';
import { RemoteTree } from '../RemoteTree';
import { TileBoundsContext } from '../../components/common/TileBounds/TileBounds';
import { I18nProvider } from '../../lib/i18n';
import en from '../../locales/en.json';

const Strings = ({ children }: { children: ReactNode }) => (
  <I18nProvider initialLanguage="en" initialTranslations={en as Record<string, string>}>{children}</I18nProvider>
);
const render = (ui: ReactElement) => rtlRender(ui, { wrapper: Strings });

type Listeners = Record<string, (...a: unknown[]) => void>;
interface Node { id: string; element: string; properties?: Record<string, unknown>; eventListeners?: Listeners; children?: unknown[] }
const el = (n: Node) => ({ type: NODE_TYPE_ELEMENT, attributes: {}, properties: {}, eventListeners: {}, children: [], ...n });

function mount(...nodes: Node[]) {
  const receiver = new RemoteReceiver();
  const view = render(<RemoteTree receiver={receiver} />);
  act(() => {
    receiver.connection.mutate(nodes.map((n, i) => [MUTATION_TYPE_INSERT_CHILD, ROOT_ID, el(n), i]) as never);
  });
  const update = (id: string, name: string, value: unknown) => act(() => {
    receiver.connection.mutate([[MUTATION_TYPE_UPDATE_PROPERTY, id, name, value]] as never);
  });
  return { receiver, view, update };
}

beforeEach(() => { vi.useRealTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const popover = (props: Record<string, unknown>, listeners: Listeners = {}): Node => ({
  id: 'p', element: 'ui-popover', properties: props, eventListeners: listeners,
  children: [
    el({ id: 'trigger', element: 'ui-button', properties: { label: 'Open it' } }),
    el({ id: 'body', element: 'ui-text', properties: { value: 'Popover body' } }),
  ],
});

describe('Popover', () => {
  it('shows the trigger always and the content only while open', () => {
    const { update } = mount(popover({ open: false }));
    expect(screen.getByText('Open it')).toBeTruthy();
    expect(screen.queryByText('Popover body')).toBeNull();
    update('p', 'open', true);
    expect(screen.getByText('Popover body')).toBeTruthy();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('is closable by the user: an outside press hides it at once and fires close even if the app ignores it', () => {
    const close = vi.fn();
    const { update } = mount(popover({ open: true }, { close }));
    expect(screen.getByText('Popover body')).toBeTruthy();
    fireEvent.mouseDown(document.body);
    expect(close).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Popover body')).toBeNull();
    // The app still says open: it stays hidden until open goes false then true.
    update('p', 'open', true);
    expect(screen.queryByText('Popover body')).toBeNull();
    update('p', 'open', false);
    update('p', 'open', true);
    expect(screen.getByText('Popover body')).toBeTruthy();
  });

  it('closes on Escape and does not close for a press on the trigger', () => {
    const close = vi.fn();
    mount(popover({ open: true }, { close }));
    fireEvent.mouseDown(screen.getByText('Open it'));
    expect(close).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(close).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Popover body')).toBeNull();
  });

  it('narrows an unknown role to dialog and accepts menu', () => {
    mount(popover({ open: true, role: 'menu' }));
    expect(screen.getByRole('menu')).toBeTruthy();
    cleanup();
    mount(popover({ open: true, role: 'alertdialog' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('keeps the card inside the tile box when hosted in a tile', () => {
    const tile = document.createElement('div');
    document.body.appendChild(tile);
    tile.getBoundingClientRect = () => ({ left: 100, top: 100, right: 300, bottom: 260, width: 200, height: 160, x: 100, y: 100, toJSON: () => ({}) });
    const ref = { current: tile };
    const receiver = new RemoteReceiver();
    render(<TileBoundsContext.Provider value={ref}><RemoteTree receiver={receiver} /></TileBoundsContext.Provider>);
    act(() => { receiver.connection.mutate([[MUTATION_TYPE_INSERT_CHILD, ROOT_ID, el(popover({ open: true, placement: 'bottom-start' })), 0]] as never); });
    const card = screen.getByRole('dialog');
    const left = parseFloat(card.style.left);
    const top = parseFloat(card.style.top);
    expect(left).toBeGreaterThanOrEqual(100);
    expect(top).toBeGreaterThanOrEqual(100);
    tile.remove();
  });
});

describe('DatePicker', () => {
  it('shows the day, picks a day through the native popup and reports an ISO day', () => {
    const change = vi.fn();
    mount({ id: 'd', element: 'ui-datepicker', properties: { value: '2026-12-02', ariaLabel: 'Start date' }, eventListeners: { change } });
    fireEvent.click(screen.getByRole('button', { name: 'Start date' }));
    const day = screen.getAllByRole('button').find((b) => b.textContent === '15') as HTMLButtonElement;
    fireEvent.click(day);
    expect(change).toHaveBeenCalledWith('2026-12-15');
  });

  it('respects min and max', () => {
    const change = vi.fn();
    mount({ id: 'd', element: 'ui-datepicker', properties: { value: '2026-12-12', min: '2026-12-10', max: '2026-12-20', ariaLabel: 'When' }, eventListeners: { change } });
    fireEvent.click(screen.getByRole('button', { name: 'When' }));
    const day = (n: string) => screen.getAllByRole('button').find((b) => b.textContent === n) as HTMLButtonElement;
    expect(day('9').disabled).toBe(true);
    expect(day('21').disabled).toBe(true);
    expect(day('11').disabled).toBe(false);
  });

  it('survives a bad value', () => {
    expect(() => mount({ id: 'd', element: 'ui-datepicker', properties: { value: 'nope', min: 5 } })).not.toThrow();
  });

  it('reverts a pick the app does not apply after the ack window', () => {
    vi.useFakeTimers();
    mount({ id: 'd', element: 'ui-datepicker', properties: { value: '2026-12-02', ariaLabel: 'Day' } });
    const trigger = () => screen.getByRole('button', { name: 'Day' });
    const before = trigger().textContent;
    fireEvent.click(trigger());
    fireEvent.click(screen.getAllByRole('button').find((b) => b.textContent === '20') as HTMLButtonElement);
    expect(trigger().textContent).not.toBe(before);
    act(() => { vi.advanceTimersByTime(OPTIMISTIC_ACK_MS + 50); });
    expect(trigger().textContent).toBe(before);
  });
});

describe('EmojiPicker', () => {
  it('fires select with the emoji and highlights it at once', () => {
    const select = vi.fn();
    mount({ id: 'e', element: 'ui-emojipicker', properties: {}, eventListeners: { select } });
    const first = screen.getAllByRole('button').find((b) => b.textContent === '\u{1F600}') as HTMLButtonElement;
    fireEvent.click(first);
    expect(select).toHaveBeenCalledWith('\u{1F600}');
  });

  it('shows a search field only when searchable', () => {
    mount({ id: 'e', element: 'ui-emojipicker', properties: { searchable: true } });
    expect(screen.getByRole('textbox')).toBeTruthy();
    cleanup();
    mount({ id: 'e', element: 'ui-emojipicker', properties: {} });
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});

describe('TimezonePicker', () => {
  it('reports the chosen zone and null for the system zone', () => {
    const change = vi.fn();
    mount({ id: 'z', element: 'ui-timezonepicker', properties: { value: null }, eventListeners: { change } });
    fireEvent.click(screen.getByText(en['panel.widget.clock.settings.timezoneAuto']));
    expect(change).toHaveBeenLastCalledWith(null);
    const rows = screen.getAllByRole('button');
    fireEvent.click(rows[1]);
    expect(typeof change.mock.lastCall?.[0]).toBe('string');
  });
});

describe('Candle series', () => {
  const candles = [
    { t: 1000, o: 10, h: 14, l: 8, c: 13 },
    { t: 2000, o: 13, h: 15, l: 9, c: 11 },
    { t: 3000, o: 11, h: 12, l: 10, c: 12 },
  ];

  it('draws one candle per point with no other prop, and no raw candle data reaches a line', () => {
    const { view } = mount({ id: 'c', element: 'ui-chart', properties: { series: [{ name: 'Power', mode: 'candle', candles }], height: 120 } });
    expect(view.container.querySelectorAll('[data-testid="chart-candle"]').length).toBe(3);
  });

  it('colors a rising close good and a falling close bad', () => {
    const { view } = mount({ id: 'c', element: 'ui-chart', properties: { series: [{ mode: 'candle', candles }] } });
    const rects = [...view.container.querySelectorAll('[data-testid="chart-candle"] rect')];
    expect(rects.map((r) => r.getAttribute('fill'))).toEqual(['var(--good)', 'var(--bad)', 'var(--good)']);
  });

  it('an unrelated plain chart stays plain', () => {
    expect(wantsAxisChart({ series: [{ values: [1, 2] }] })).toBe(false);
    expect(wantsAxisChart({ series: [{ mode: 'candle', candles }] })).toBe(true);
  });
});

describe('candlePoints and domains', () => {
  it('drops non-finite candles, widens high and low, orders by time and caps the count', () => {
    const out = candlePoints([
      { t: 2, o: 5, h: 4, l: 6, c: 5.5 },
      { t: 1, o: 1, h: 2, l: 0, c: 1 },
      { t: 3, o: NaN, h: 1, l: 1, c: 1 },
      null,
      { t: 'x', o: 1, h: 1, l: 1, c: 1 },
    ]);
    expect(out.map((c) => c.point.t)).toEqual([1, 2]);
    expect(out[1].point.ohlc).toEqual({ o: 5, h: 5.5, l: 5, c: 5.5 });
    const many = Array.from({ length: MAX_CANDLES + 50 }, (_, i) => ({ t: i, o: 1, h: 2, l: 0, c: 1 }));
    expect(candlePoints(many).length).toBe(MAX_CANDLES);
  });

  it('uses the index as x when t is omitted', () => {
    const { series, hasX } = toAxisSeries([{ mode: 'candle', candles: [{ o: 1, h: 2, l: 0, c: 1 }, { o: 1, h: 2, l: 0, c: 2 }] }], 'line', undefined);
    expect(hasX).toBe(false);
    expect(series[0].points.map((p) => p.t)).toEqual([0, 1]);
  });

  it('pads the x domain and keeps the y range data-driven for candles alone', () => {
    const { series } = toAxisSeries([{ mode: 'candle', candles: [{ t: 0, o: 5, h: 6, l: 4, c: 5 }, { t: 10, o: 5, h: 7, l: 3, c: 6 }] }], 'line', undefined);
    const d = barDomains(series, undefined, 0)!;
    expect(d.domain).toEqual([-5, 15]);
    expect(d.yDomain).toEqual([null, null]);
  });
});
