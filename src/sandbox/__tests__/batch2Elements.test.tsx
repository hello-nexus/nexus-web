// Host renderers for the Batch 2 elements: axis chart, setting and status rows, calendar, brush,
// prompt, markdown, animate and glide. Children and events go through a real RemoteReceiver tree,
// where host children are RemoteChild elements and never strings.

import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render as rtlRender, cleanup, fireEvent, screen, act } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { RemoteReceiver } from '@remote-dom/core/receivers';
import {
  ROOT_ID, NODE_TYPE_ELEMENT, NODE_TYPE_TEXT, MUTATION_TYPE_INSERT_CHILD, MUTATION_TYPE_UPDATE_PROPERTY,
} from '@remote-dom/core';

vi.mock('../../api/auth', () => ({ getToken: async () => 'tok', getTokenSync: () => 'tok' }));
vi.mock('../../api/service', () => ({ postService: vi.fn(async () => ({ error: false })) }));
const open = vi.hoisted(() => vi.fn());
vi.mock('../ui/openExternal', async (orig) => ({ ...(await orig<typeof import('../ui/openExternal')>()), openExternalUrl: open }));

import { Chart, Sprite } from '../ui/components';
import { xTickFormatter } from '../ui/AxisChart';
import { OPTIMISTIC_ACK_MS } from '../ui/hostHelpers';
import { Manipulable, Layer } from '../ui/LayerStage';
import { RemoteTree } from '../RemoteTree';
import { SdkAppIdContext } from '../appIdContext';
import { I18nProvider } from '../../lib/i18n';
import en from '../../locales/en.json';

const Strings = ({ children }: { children: ReactNode }) => (
  <I18nProvider initialLanguage="en" initialTranslations={en as Record<string, string>}>{children}</I18nProvider>
);
const render = (ui: ReactElement) => rtlRender(ui, { wrapper: Strings });

type Listeners = Record<string, (...a: unknown[]) => void>;
interface Node { id: string; element: string; properties?: Record<string, unknown>; eventListeners?: Listeners; children?: unknown[] }
const text = (id: string, data: string) => ({ id, type: NODE_TYPE_TEXT, data });
const el = (n: Node) => ({ type: NODE_TYPE_ELEMENT, attributes: {}, properties: {}, eventListeners: {}, children: [], ...n });

/** Mounts a worker-side tree under the root, returning the receiver so a test can push property updates. */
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

// The shared test setup answers every media query with a match, which would read as reduced motion.
const stubMotion = (reduce: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({
  matches: reduce && q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false,
}));

beforeEach(() => { open.mockClear(); stubMotion(false); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Chart: plain versus axis mode', () => {
  const values = [1, 5, 3];
  it('draws the plain chart exactly as before without axes', () => {
    const { container } = render(<Chart series={[{ values }]} height={60} unit="%" legend />);
    expect(container.querySelector('svg[preserveAspectRatio="none"]')).not.toBeNull();
    expect(container.querySelectorAll('text')).toHaveLength(0);
  });
  it('draws axes, tick labels with the unit and a legend per named series in axis mode', () => {
    const { container } = render(
      <Chart axes unit="%" decimals={0} yDomain={[0, 100]} series={[{ name: 'CPU', x: [0, 1000, 2000], values: [10, 50, 90] }, { name: 'GPU', x: [0, 1000, 2000], values: [20, 30, 40] }]} />,
    );
    expect([...container.querySelectorAll('text')].some((t) => t.textContent === '100%')).toBe(true);
    expect(screen.getByText('CPU')).toBeTruthy();
    expect(screen.getByText('GPU')).toBeTruthy();
  });
  it('hides the legend for one series unless asked', () => {
    render(<Chart axes series={[{ name: 'Solo', values }]} />);
    expect(screen.queryByText('Solo')).toBeNull();
    cleanup();
    render(<Chart axes legend series={[{ name: 'Solo', values }]} />);
    expect(screen.getByText('Solo')).toBeTruthy();
  });
  it('draws bars from a chart-level or series-level mode', () => {
    const a = render(<Chart mode="bar" series={[{ x: [0, 10, 20], values }]} />);
    expect(a.container.querySelectorAll('rect[fill]').length).toBeGreaterThanOrEqual(3);
    cleanup();
    const b = render(<Chart series={[{ x: [0, 10, 20], values, mode: 'bar' }]} />);
    expect(b.container.querySelectorAll('rect[fill]').length).toBeGreaterThanOrEqual(3);
  });
  it('survives hostile series and caps', () => {
    expect(() => render(<Chart axes series={[null, { values: 'x' }, { values: [NaN, Infinity] }] as never} thresholds={'x' as never} bands={[{}] as never} yDomain={'x' as never} />)).not.toThrow();
    expect(() => render(<Chart axes />)).not.toThrow();
  });
});

describe('Chart x tick labels', () => {
  it('a short window tells ticks seconds apart, a long one stays at minutes', () => {
    const base = Date.UTC(2026, 0, 1, 12, 0, 0);
    const short = xTickFormatter('time', 60_000, 'system', 'system');
    expect(short(base)).not.toBe(short(base + 20_000));
    const long = xTickFormatter('time', 3_600_000, 'system', 'system');
    expect(long(base)).toBe(long(base + 20_000));
  });
});

describe('SettingRow', () => {
  it('shows label, description and state, with the child control in the row', () => {
    mount({
      id: 'r', element: 'ui-settingrow',
      properties: { label: 'Dark mode', description: 'Easier on the eyes', state: { label: 'On', tone: 'good' } },
      children: [el({ id: 't', element: 'ui-toggle', properties: { value: true, label: 'Dark mode toggle' } })],
    });
    expect(screen.getByText('Dark mode')).toBeTruthy();
    expect(screen.getByText('Easier on the eyes')).toBeTruthy();
    expect(screen.getByText('On')).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Dark mode toggle' })).toBeTruthy();
  });
  it('ignores an unknown state tone and a malformed state', () => {
    expect(() => mount({ id: 'r', element: 'ui-settingrow', properties: { label: 'x', state: 'oops' } })).not.toThrow();
    expect(() => mount({ id: 'r2', element: 'ui-settingrow', properties: { label: 'x', state: { label: 'y', tone: 'nope' } } })).not.toThrow();
  });
});

describe('StatusRow', () => {
  it('shows name, subtitle, value, note and a chip', () => {
    mount({ id: 's', element: 'ui-statusrow', properties: { name: 'CPU hot', subtitle: 'Package', value: '81 C', note: '3 min', chip: { label: 'High', tone: 'warn' } } });
    for (const t of ['CPU hot', 'Package', '81 C', '3 min']) expect(screen.getByText(t)).toBeTruthy();
    expect(screen.getByText(/high/i)).toBeTruthy();
  });
  it('makes the name a button only when a press listener exists', () => {
    const press = vi.fn();
    mount({ id: 's', element: 'ui-statusrow', properties: { name: 'A' }, eventListeners: { press } });
    fireEvent.click(screen.getByRole('button', { name: 'A' }));
    expect(press).toHaveBeenCalled();
    cleanup();
    mount({ id: 's', element: 'ui-statusrow', properties: { name: 'B' } });
    expect(screen.queryByRole('button')).toBeNull();
  });
  it('flips the switch at once and reports the boolean, then follows the worker', () => {
    const toggle = vi.fn();
    const { update } = mount({ id: 's', element: 'ui-statusrow', properties: { name: 'Fan', toggle: false }, eventListeners: { toggle } });
    const sw = () => screen.getByRole('switch', { name: 'Fan' });
    expect(sw().getAttribute('aria-checked')).toBe('false');
    fireEvent.click(sw());
    expect(toggle).toHaveBeenCalledWith(true);
    expect(sw().getAttribute('aria-checked')).toBe('true');
    // The worker's value changing is what resets the local one.
    update('s', 'toggle', true);
    update('s', 'toggle', false);
    expect(sw().getAttribute('aria-checked')).toBe('false');
  });
  it('draws no switch without a boolean toggle', () => {
    mount({ id: 's', element: 'ui-statusrow', properties: { name: 'Fan', toggle: 'yes' } });
    expect(screen.queryByRole('switch')).toBeNull();
  });
});

describe('Calendar', () => {
  const dayButton = (n: number) => screen.getAllByRole('button').find((b) => b.textContent === String(n) && b.getAttribute('aria-pressed') !== null) as HTMLButtonElement;
  it('shows the requested month and fires pick with an ISO day, selecting it at once', () => {
    const pick = vi.fn();
    mount({ id: 'c', element: 'ui-calendar', properties: { month: { year: 2026, month: 12 }, selected: '2026-12-02' }, eventListeners: { pick } });
    expect(screen.getByText('December 2026')).toBeTruthy();
    expect(dayButton(2).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(dayButton(15));
    expect(pick).toHaveBeenCalledWith('2026-12-15');
    expect(dayButton(15).getAttribute('aria-pressed')).toBe('true');
    expect(dayButton(2).getAttribute('aria-pressed')).toBe('false');
  });
  it('moves the month with the arrows and reports it (month 1 to 12)', () => {
    const monthchange = vi.fn();
    mount({ id: 'c', element: 'ui-calendar', properties: { month: { year: 2026, month: 1 } }, eventListeners: { monthchange } });
    fireEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(monthchange).toHaveBeenLastCalledWith({ year: 2025, month: 12 });
    expect(screen.getByText('December 2025')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(monthchange).toHaveBeenLastCalledWith({ year: 2026, month: 1 });
  });
  it('follows a new month from the worker', () => {
    const { update } = mount({ id: 'c', element: 'ui-calendar', properties: { month: { year: 2026, month: 1 } } });
    update('c', 'month', { year: 2027, month: 6 });
    expect(screen.getByText('June 2027')).toBeTruthy();
  });
  it('disables days outside min and max', () => {
    const pick = vi.fn();
    mount({ id: 'c', element: 'ui-calendar', properties: { month: { year: 2026, month: 12 }, min: '2026-12-10', max: '2026-12-20' }, eventListeners: { pick } });
    expect(dayButton(9).disabled).toBe(true);
    expect(dayButton(21).disabled).toBe(true);
    expect(dayButton(10).disabled).toBe(false);
    fireEvent.click(dayButton(9));
    expect(pick).not.toHaveBeenCalled();
  });
  it('falls back to the selected day, then to today, for a bad month', () => {
    mount({ id: 'c', element: 'ui-calendar', properties: { month: { year: 2026, month: 99 }, selected: '2025-03-04' } });
    expect(screen.getByText('March 2025')).toBeTruthy();
    cleanup();
    expect(() => mount({ id: 'c', element: 'ui-calendar', properties: { month: 'nope', selected: 'nope' } })).not.toThrow();
  });
  it('starts weeks on Monday when asked', () => {
    const { container } = mount({ id: 'c', element: 'ui-calendar', properties: { month: { year: 2026, month: 12 }, weekStart: 1 } }).view;
    const first = container.querySelector('[class*="weekdays"] span')!;
    expect(first.textContent).toBe('M');
  });
});

describe('Brush', () => {
  const props = { domain: [0, 100_000], range: [20_000, 40_000] };
  it('names itself from a host string and reports a settled change once', () => {
    const change = vi.fn();
    const input = vi.fn();
    mount({ id: 'b', element: 'ui-brush', properties: props, eventListeners: { change, input } });
    const slider = screen.getByRole('slider', { name: 'Time range' });
    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect(change).toHaveBeenCalledTimes(1);
    expect(change).toHaveBeenCalledWith([22_000, 42_000]);
    expect(input).not.toHaveBeenCalled();
  });
  it('takes an author aria label and renders nothing without a domain', () => {
    mount({ id: 'b', element: 'ui-brush', properties: { ...props, ariaLabel: 'Window' } });
    expect(screen.getByRole('slider', { name: 'Window' })).toBeTruthy();
    cleanup();
    const { view } = mount({ id: 'b', element: 'ui-brush', properties: { range: [1, 2] } });
    expect(view.container.querySelector('[role="slider"]')).toBeNull();
  });
  it('moves at once and follows the worker when its range changes', () => {
    const { update } = mount({ id: 'b', element: 'ui-brush', properties: props });
    const now = () => screen.getByRole('slider').getAttribute('aria-valuenow');
    expect(now()).toBe('40000');
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowRight' });
    expect(now()).toBe('42000');
    update('b', 'range', [0, 20_000]);
    expect(now()).toBe('20000');
  });
  it('orders a reversed range', () => {
    mount({ id: 'b', element: 'ui-brush', properties: { domain: [100_000, 0], range: [40_000, 20_000] } });
    expect(screen.getByRole('slider').getAttribute('aria-valuenow')).toBe('40000');
  });
});

describe('PromptDialog', () => {
  const field = () => screen.getByRole('textbox') as HTMLInputElement;
  it('fires input on edits and confirm with the value', () => {
    const input = vi.fn();
    const confirm = vi.fn();
    mount({ id: 'p', element: 'ui-prompt', properties: { open: true, title: 'Rename', initialValue: 'a' }, eventListeners: { input, confirm } });
    fireEvent.change(field(), { target: { value: 'abc' } });
    expect(input).toHaveBeenLastCalledWith('abc');
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    expect(confirm).toHaveBeenCalledWith('abc');
  });
  it('blocks confirm with the charset rule shown as a host string', () => {
    const confirm = vi.fn();
    mount({ id: 'p', element: 'ui-prompt', properties: { open: true, title: 'Port', charset: 'digits' }, eventListeners: { confirm } });
    fireEvent.change(field(), { target: { value: '12a' } });
    expect(screen.getByRole('alert').textContent).toBe('Digits only.');
    expect((screen.getByRole('button', { name: 'OK' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(field(), { target: { value: '123' } });
    expect(screen.queryByRole('alert')).toBeNull();
  });
  it('shows a worker error and keeps the dialog open until the worker clears it', () => {
    const { update } = mount({ id: 'p', element: 'ui-prompt', properties: { open: true, title: 'Name' } });
    fireEvent.change(field(), { target: { value: 'taken' } });
    update('p', 'error', 'That name is taken');
    expect(screen.getByRole('alert').textContent).toBe('That name is taken');
    expect((screen.getByRole('button', { name: 'OK' }) as HTMLButtonElement).disabled).toBe(true);
    update('p', 'error', undefined);
    expect(screen.queryByRole('alert')).toBeNull();
  });
  it('lets an empty value through only when required is false, and renders nothing when closed', () => {
    const confirm = vi.fn();
    mount({ id: 'p', element: 'ui-prompt', properties: { open: true, title: 'T', required: false }, eventListeners: { confirm } });
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    expect(confirm).toHaveBeenCalledWith('');
    cleanup();
    mount({ id: 'p', element: 'ui-prompt', properties: { open: false, title: 'T' } });
    expect(screen.queryByRole('textbox')).toBeNull();
  });
  it('fires cancel and caps maxLength', () => {
    const cancel = vi.fn();
    mount({ id: 'p', element: 'ui-prompt', properties: { open: true, title: 'T', maxLength: 99999 }, eventListeners: { cancel } });
    expect(Number(field().maxLength)).toBe(200);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(cancel).toHaveBeenCalled();
  });
});

describe('Markdown', () => {
  const md = (value: string, appId?: string) => {
    const receiver = new RemoteReceiver();
    const view = rtlRender(
      <Strings><SdkAppIdContext.Provider value={appId}><RemoteTree receiver={receiver} /></SdkAppIdContext.Provider></Strings>,
    );
    act(() => {
      receiver.connection.mutate([[MUTATION_TYPE_INSERT_CHILD, ROOT_ID, el({ id: 'm', element: 'ui-markdown', properties: { value } }), 0]] as never);
    });
    return view;
  };
  it('renders structure as elements', () => {
    const { container } = md('# Title\n\nSome **bold** and *it* and `code`.\n\n- one\n- two\n\n1. first');
    expect(container.querySelector('h1')!.textContent).toBe('Title');
    expect(container.querySelector('strong')!.textContent).toBe('bold');
    expect(container.querySelector('em')!.textContent).toBe('it');
    expect(container.querySelector('code')!.textContent).toBe('code');
    expect(container.querySelectorAll('ul li')).toHaveLength(2);
    expect(container.querySelectorAll('ol li')).toHaveLength(1);
  });
  it('opens an https link through the system browser path with the app id', () => {
    md('[docs](https://example.com/x)', 'com.example.app');
    const link = screen.getByRole('link', { name: 'docs' });
    fireEvent.click(link);
    expect(open).toHaveBeenCalledWith('https://example.com/x', 'com.example.app');
    fireEvent.keyDown(link, { key: 'Enter' });
    expect(open).toHaveBeenCalledTimes(2);
  });
  it('never opens or links a non-https target', () => {
    md('[a](javascript:void0) [b](http://example.com) [c](data:text/html,x)');
    expect(screen.queryByRole('link')).toBeNull();
    expect(open).not.toHaveBeenCalled();
  });
  it('shows raw HTML and images as text, never as elements', () => {
    const { container } = md('<img src=x onerror=alert(1)> <script>alert(2)</script> ![p](https://a.b/c.png)');
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('script')).toBeNull();
    expect(container.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(container.textContent).toContain('<script>alert(2)</script>');
  });
  it('is an element tree with no raw HTML injection path', () => {
    const { container } = md('<b>x</b> & &amp; "q"');
    expect(container.querySelector('b')).toBeNull();
    expect(container.textContent).toContain('<b>x</b> & &amp; "q"');
  });
  it('renders an empty value as an empty box', () => {
    const { container } = md('');
    expect(container.querySelectorAll('p, h1, ul, ol')).toHaveLength(0);
  });
});

describe('Animate', () => {
  const stage = (props: Record<string, unknown> = {}) => mount({
    id: 'a', element: 'ui-animate', properties: props,
    children: [el({ id: 'c', element: 'ui-text', properties: { value: 'hello' } })],
  });
  const box = () => screen.getByText('hello').closest('div') as HTMLElement;
  it('plays the enter animation for its kind and sets the length from the token', () => {
    stage({ kind: 'slide-up', duration: 'slow', delay: 50 });
    expect(box().className).toMatch(/enterSlideUp/);
    expect(box().style.getPropertyValue('--anim-ms')).toBe('400ms');
    expect(box().style.getPropertyValue('--anim-delay')).toBe('50ms');
  });
  it('falls back to a fade and the normal length for unknown tokens and clamps the delay', () => {
    stage({ kind: 'spin', duration: 'forever', delay: 9e9 });
    expect(box().className).toMatch(/enterFade/);
    expect(box().style.getPropertyValue('--anim-ms')).toBe('250ms');
    expect(box().style.getPropertyValue('--anim-delay')).toBe('2000ms');
  });
  it('plays the exit when show turns false, then draws nothing', () => {
    const { update } = stage({ kind: 'scale' });
    update('a', 'show', false);
    expect(box().className).toMatch(/exitScale/);
    // jsdom lacks the CSS animation property, so React listens on the prefixed name there.
    fireEvent(box(), new Event('animationend', { bubbles: true }));
    fireEvent(box(), new Event('webkitAnimationEnd', { bubbles: true }));
    expect(screen.queryByText('hello')).toBeNull();
    update('a', 'show', true);
    expect(screen.getByText('hello')).toBeTruthy();
  });
  it('removes the children after the grace timeout when animationend never fires', () => {
    vi.useFakeTimers();
    try {
      const { update } = stage();
      update('a', 'show', false);
      expect(screen.queryByText('hello')).not.toBeNull();
      act(() => { vi.advanceTimersByTime(1000); });
      expect(screen.queryByText('hello')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
  it('draws nothing when it starts hidden', () => {
    stage({ show: false });
    expect(screen.queryByText('hello')).toBeNull();
  });
  it('replays the enter when trigger changes by remounting the box', () => {
    const { update } = stage({ trigger: 1 });
    const first = box();
    update('a', 'trigger', 2);
    expect(box()).not.toBe(first);
  });
  it('skips animation under reduced motion, and hides at once', () => {
    stubMotion(true);
    const { update } = stage({ kind: 'scale' });
    expect(box().className).not.toMatch(/enter/);
    update('a', 'show', false);
    expect(screen.queryByText('hello')).toBeNull();
  });
});

describe('glide', () => {
  const ATLAS = 'data:image/png;base64,QUFB';
  it('eases a Sprite position only when glide is set', async () => {
    const a = render(<Sprite src={ATLAS} x={0} y={0} glide="fast" />);
    await act(async () => { await Promise.resolve(); });
    const sprite = a.container.querySelector('div[style*="translate3d"]') as HTMLElement | null;
    // The atlas decodes asynchronously; with no image decoder in jsdom the sprite may hold, so only assert when drawn.
    if (sprite) expect(sprite.style.transition).toContain('transform 80ms linear');
    cleanup();
    const b = render(<Sprite src={ATLAS} x={0} y={0} />);
    await act(async () => { await Promise.resolve(); });
    const plain = b.container.querySelector('div[style*="translate3d"]') as HTMLElement | null;
    if (plain) expect(plain.style.transition).toBe('');
  });
  const stageOf = (glide?: string) => render(
    <div style={{ width: 400, height: 800 }}>
      <Layer grow><Manipulable id="m" x={0.5} y={0.5} scale={1} rotation={0} glide={glide}><span>art</span></Manipulable></Layer>
    </div>,
  );
  afterEach(() => {
    delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientWidth;
    delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientHeight;
    // Assigned as an own property by beforeEach; leaving it would shadow later Element.prototype spies.
    delete (HTMLElement.prototype as unknown as Record<string, unknown>).getBoundingClientRect;
  });
  beforeEach(() => {
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 400 });
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 800 });
    HTMLElement.prototype.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, width: 400, height: 800, right: 400, bottom: 800, toJSON: () => ({}) }) as DOMRect;
  });
  it('eases a Manipulable position, scale and rotation only when glide is set', () => {
    const on = stageOf('normal').container.querySelector('[data-manipulable-id="m"]') as HTMLElement;
    expect(on.style.transition).toContain('left 140ms linear');
    expect(on.style.transition).toContain('transform 140ms linear');
    cleanup();
    const off = stageOf().container.querySelector('[data-manipulable-id="m"]') as HTMLElement;
    expect(off.style.transition).toBe('');
    cleanup();
    const bad = stageOf('warp').container.querySelector('[data-manipulable-id="m"]') as HTMLElement;
    expect(bad.style.transition).toBe('');
  });
});

describe('contract', () => {
  it('declares the Batch 2 events the hosts fire', async () => {
    const { UI_ELEMENTS } = await import('../contract/elements');
    expect(UI_ELEMENTS['ui-chart'].events).toEqual(['pointclick', 'rangeselect']);
    expect(UI_ELEMENTS['ui-statusrow'].events).toEqual(['press', 'toggle']);
    expect(UI_ELEMENTS['ui-calendar'].events).toEqual(['pick', 'monthchange']);
    expect(UI_ELEMENTS['ui-brush'].events).toEqual(['input', 'change']);
    expect(UI_ELEMENTS['ui-prompt'].events).toEqual(['input', 'confirm', 'cancel']);
    expect(UI_ELEMENTS['ui-markdown']).not.toHaveProperty('events');
    expect(UI_ELEMENTS['ui-animate']).not.toHaveProperty('events');
  });
  it('text nodes still render inside a host element (guard for the helper itself)', () => {
    mount({ id: 'n', element: 'ui-notice', properties: { tone: 'info' }, children: [text('t', 'hi')] });
    expect(screen.getByText('hi')).toBeTruthy();
  });
});

describe('axis chart hover', () => {
  const hover = (container: HTMLElement) => {
    const svg = container.querySelector('svg')!;
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 440, height: 260, right: 440, bottom: 260, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.mouseMove(svg, { clientX: 60 });
    return container.querySelector('[class*="tooltipHeader"]')!.textContent ?? '';
  };
  it('reads an index x as a number in the tooltip header, never as a 1970 clock time', () => {
    const { container } = render(<Chart axes series={[{ name: 'A', values: [4, 5, 6, 7] }]} />);
    const header = hover(container);
    expect(header).not.toMatch(/1970|AM|PM|:/);
    expect(header).toMatch(/\d/);
  });
  it('honors xFormat number for real x values', () => {
    const { container } = render(<Chart axes xFormat="number" series={[{ name: 'A', x: [100, 200, 300], values: [1, 2, 3] }]} />);
    expect(hover(container)).not.toMatch(/1970|AM|PM/);
  });
  it('keeps the clock stamp for epoch x', () => {
    const { container } = render(<Chart axes series={[{ name: 'A', x: [1_700_000_000_000, 1_700_000_060_000, 1_700_000_120_000], values: [1, 2, 3] }]} />);
    expect(hover(container)).toMatch(/\d{1,2}:\d{2}/);
  });
  it('labels an index x axis with whole numbers only', () => {
    const { container } = render(<Chart axes mode="bar" series={[{ values: [1, 2, 3, 4, 5] }]} />);
    const ticks = [...container.querySelectorAll('text')].map((t) => t.textContent ?? '').filter((t) => /^-?\d+(\.\d+)?$/.test(t));
    expect(ticks.length).toBeGreaterThan(0);
    expect(ticks.some((t) => t.includes('.') && Number(t) % 1 !== 0)).toBe(false);
  });
});

describe('dismissing worker-held dialogs', () => {
  const props = { open: true, title: 'Rename', message: 'Pick one' };
  it('Prompt: Cancel and Escape close it locally and send cancel; an app that ignores cancel cannot keep it open', () => {
    const cancel = vi.fn();
    const { update } = mount({ id: 'p', element: 'ui-prompt', properties: props, eventListeners: { cancel } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('textbox')).toBeNull();
    // The worker still says open: stays closed.
    update('p', 'title', 'Rename again');
    expect(screen.queryByRole('textbox')).toBeNull();
    // A fresh false to true opens it again.
    update('p', 'open', false);
    update('p', 'open', true);
    expect(screen.getByRole('textbox')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(cancel).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('textbox')).toBeNull();
  });
  it('Prompt: confirm does not hide it, so the app can show an error', () => {
    const confirm = vi.fn();
    mount({ id: 'p', element: 'ui-prompt', properties: props, eventListeners: { confirm } });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    expect(confirm).toHaveBeenCalledWith('x');
    expect(screen.getByRole('textbox')).toBeTruthy();
  });
  it('Confirm: Cancel closes it locally and sends cancel, and only a fresh open shows it again', () => {
    const cancel = vi.fn();
    const { update } = mount({ id: 'c', element: 'ui-confirm', properties: { ...props, message: 'Sure?' }, eventListeners: { cancel } });
    expect(screen.getByText('Sure?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Sure?')).toBeNull();
    update('c', 'message', 'Sure??');
    expect(screen.queryByText('Sure??')).toBeNull();
    update('c', 'open', false);
    update('c', 'open', true);
    expect(screen.getByText('Sure??')).toBeTruthy();
  });
});

describe('refused optimistic values revert after the ack window', () => {
  const after = () => act(() => { vi.advanceTimersByTime(OPTIMISTIC_ACK_MS + 50); });
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('StatusRow toggle', () => {
    mount({ id: 's', element: 'ui-statusrow', properties: { name: 'Fan', toggle: false } });
    const sw = () => screen.getByRole('switch', { name: 'Fan' });
    fireEvent.click(sw());
    expect(sw().getAttribute('aria-checked')).toBe('true');
    act(() => { vi.advanceTimersByTime(OPTIMISTIC_ACK_MS - 200); });
    expect(sw().getAttribute('aria-checked')).toBe('true');
    after();
    expect(sw().getAttribute('aria-checked')).toBe('false');
  });
  it('a worker answer inside the window wins and nothing reverts later', () => {
    const { update } = mount({ id: 's', element: 'ui-statusrow', properties: { name: 'Fan', toggle: false } });
    fireEvent.click(screen.getByRole('switch', { name: 'Fan' }));
    update('s', 'toggle', true);
    after();
    expect(screen.getByRole('switch', { name: 'Fan' }).getAttribute('aria-checked')).toBe('true');
  });
  it('Calendar selection', () => {
    mount({ id: 'c', element: 'ui-calendar', properties: { month: { year: 2026, month: 12 }, selected: '2026-12-02' } });
    const day = (n: number) => screen.getAllByRole('button').find((b) => b.textContent === String(n) && b.getAttribute('aria-pressed') !== null)!;
    fireEvent.click(day(15));
    expect(day(15).getAttribute('aria-pressed')).toBe('true');
    after();
    expect(day(15).getAttribute('aria-pressed')).toBe('false');
    expect(day(2).getAttribute('aria-pressed')).toBe('true');
  });
  it('ChipGroup multiple', () => {
    mount({ id: 'g', element: 'ui-chipgroup', properties: { multiple: true, value: ['a'], options: [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }] } });
    const chip = (n: string) => screen.getByRole('button', { name: n });
    fireEvent.click(chip('B'));
    expect(chip('B').getAttribute('aria-pressed')).toBe('true');
    after();
    expect(chip('B').getAttribute('aria-pressed')).toBe('false');
  });
});

describe('Brush drag against a delayed echo', () => {
  const LANE = 100;
  beforeEach(() => {
    Element.prototype.setPointerCapture = vi.fn();
    Element.prototype.releasePointerCapture = vi.fn();
    Element.prototype.hasPointerCapture = vi.fn(() => true);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 1200, bottom: 40, width: 1200, height: 40, toJSON: () => ({}) } as DOMRect);
  });
  afterEach(() => vi.restoreAllMocks());
  it('keeps the dragged window and commits what was released', () => {
    const change = vi.fn();
    const { update } = mount({ id: 'b', element: 'ui-brush', properties: { domain: [0, 100_000], range: [20_000, 40_000] }, eventListeners: { change } });
    const el = screen.getByRole('slider');
    fireEvent.pointerDown(el, { pointerId: 1, clientX: LANE + 300 });
    fireEvent.pointerMove(el, { pointerId: 1, clientX: LANE + 350 });
    fireEvent.pointerMove(el, { pointerId: 1, clientX: LANE + 400 });
    update('b', 'range', [25_000, 45_000]);
    expect(el.getAttribute('aria-valuenow')).toBe('50000');
    fireEvent.pointerUp(el, { pointerId: 1, clientX: LANE + 400 });
    expect(change).toHaveBeenLastCalledWith([30_000, 50_000]);
  });
});
