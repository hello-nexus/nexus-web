// Host renderers for the props folded into existing elements: each prop the
// native component already had and the SDK element did not pass.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, fireEvent, screen, act } from '@testing-library/react';
import { RemoteReceiver } from '@remote-dom/core/receivers';
import { ROOT_ID, NODE_TYPE_ELEMENT, NODE_TYPE_TEXT, MUTATION_TYPE_INSERT_CHILD } from '@remote-dom/core';
import { RemoteTree } from '../RemoteTree';

const postService = vi.fn(async () => ({ error: false }));
vi.mock('../../api/auth', () => ({ getToken: async () => 'tok', getTokenSync: () => 'tok' }));
vi.mock('../../api/service', () => ({ postService: (...a: unknown[]) => postService(...(a as [])) }));

import {
  Ring, Gauge, Range, Bar, Sparkline, Slider, Stepper, Button, Input, Badge, Icon, Text,
} from '../ui/components';
import {
  ToggleHost, SelectHost, ChipGroupHost, CardHost, EmptyHost, ConfirmHost, ViewHeaderHost,
} from '../ui/richComponents';
import { SdkAppIdContext } from '../appIdContext';
import { visibleText } from '../../__tests__/panel/visibleText';

// Worker-shaped trees: children reach the host as RemoteChild elements, never as strings.
type N = ReturnType<typeof el> | ReturnType<typeof tx>;
let nid = 0;
function el(element: string, properties: Record<string, unknown> = {}, children: N[] = []) {
  return { id: `e${nid++}`, type: NODE_TYPE_ELEMENT, element, properties, attributes: {}, eventListeners: {}, children };
}
function tx(data: string) { return { id: `t${nid++}`, type: NODE_TYPE_TEXT, data }; }
function mount(root: N) {
  const receiver = new RemoteReceiver();
  const r = render(<RemoteTree receiver={receiver} />);
  act(() => { receiver.connection.mutate([[MUTATION_TYPE_INSERT_CHILD, ROOT_ID, root, 0]] as never); });
  return r;
}

afterEach(() => { cleanup(); postService.mockClear(); vi.restoreAllMocks(); });

describe('Ring', () => {
  it('renders its children in the centre', () => {
    render(<Ring value={40} label="40%"><span data-testid="mid">hi</span></Ring>);
    expect(screen.getByTestId('mid').textContent).toBe('hi');
    expect(screen.getByText('40%')).toBeTruthy();
  });
});

describe('smooth', () => {
  const fillCircle = (c: HTMLElement) => c.querySelectorAll('circle')[1];
  it('Ring jumps unless smooth is set, so published apps look the same', () => {
    const off = render(<Ring value={10} />);
    expect(fillCircle(off.container).getAttribute('class')).toBeNull();
    cleanup();
    const on = render(<Ring value={10} smooth />);
    expect(fillCircle(on.container).getAttribute('class')).toBeTruthy();
  });
  it('Gauge draws one dashed full-sweep path when smooth, even at zero', () => {
    const { container } = render(<Gauge value={0} smooth />);
    const path = container.querySelector('path[pathLength]') as SVGPathElement;
    expect(path).toBeTruthy();
    expect(path.getAttribute('opacity')).toBe('0');
    cleanup();
    const off = render(<Gauge value={0} />);
    expect(off.container.querySelector('path[pathLength]')).toBeNull();
  });
  it('Gauge dash length follows the value', () => {
    const { container } = render(<Gauge value={50} min={0} max={100} smooth />);
    expect(container.querySelector('path[pathLength]')!.getAttribute('stroke-dasharray')).toBe('0.5 1');
  });
  it('Range marks its fill as smooth only when asked', () => {
    const on = render(<Range lo={1} hi={2} min={0} max={4} smooth />);
    expect(on.container.querySelector('[data-skin-part="bar-fill"]')!.className).toMatch(/smooth/);
    cleanup();
    const off = render(<Range lo={1} hi={2} min={0} max={4} />);
    expect(off.container.querySelector('[data-skin-part="bar-fill"]')!.className).not.toMatch(/smooth/);
  });
  it('Bar turns the fill transition off with smooth false', () => {
    const off = render(<Bar value={50} smooth={false} />);
    const divs = off.container.querySelectorAll('div');
    expect((divs[divs.length - 1] as HTMLElement).style.transition).toBe('none');
  });
});

describe('Sparkline', () => {
  it('takes a height, hides the fill, and pads to a sample count', () => {
    const { container } = render(<Sparkline values={[1, 2, 3]} height={60} fill={false} strokeWidth={3} sampleCount={6} />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('height')).toBe('60');
    expect(container.querySelector('[data-skin-part="spark-fill"]')).toBeNull();
    expect(container.querySelector('[data-skin-part="spark-line"]')!.getAttribute('stroke-width')).toBe('3');
    const d = container.querySelector('[data-skin-part="spark-line"]')!.getAttribute('d')!;
    expect(d.split('L').length).toBe(6);
  });
  it('clamps an absurd height and keeps the default of 24', () => {
    expect(render(<Sparkline values={[1, 2]} height={5000} />).container.querySelector('svg')!.getAttribute('height')).toBe('200');
    cleanup();
    expect(render(<Sparkline values={[1, 2]} />).container.querySelector('svg')!.getAttribute('height')).toBe('24');
  });
});

describe('Stepper', () => {
  it('forwards label as the group name, and orientation and pad', () => {
    const { container } = render(<Stepper value={5} label="Volume" orientation="horizontal" pad={false} />);
    const group = screen.getByRole('group', { name: 'Volume' });
    expect(group).toBeTruthy();
    expect(container.textContent).toContain('5');
    expect(container.textContent).not.toContain('05');
  });
  it('pads by default', () => {
    expect(render(<Stepper value={5} />).container.textContent).toContain('05');
  });
});

describe('Toggle', () => {
  it('keeps the label aria-only by default, as it was before', () => {
    const { container } = render(<ToggleHost value label="Wi-Fi" />);
    expect(container.textContent).toBe('');
    expect(screen.getByRole('switch', { name: 'Wi-Fi' })).toBeTruthy();
  });
  it('showLabel draws it beside the switch and names the switch with it', () => {
    render(<ToggleHost value label="Wi-Fi" showLabel />);
    expect(screen.getByText('Wi-Fi')).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Wi-Fi' })).toBeTruthy();
  });
  it('a press on the label flips it', () => {
    const change = vi.fn();
    render(<ToggleHost value={false} label="Wi-Fi" showLabel __events={{ change }} />);
    fireEvent.click(screen.getByText('Wi-Fi'));
    expect(change).toHaveBeenCalledWith(true);
  });
  it('mixed reads as a mixed checkbox and a press sets all on', () => {
    const change = vi.fn();
    render(<ToggleHost value={false} mixed size="sm" __events={{ change }} />);
    const box = screen.getByRole('checkbox');
    expect(box.getAttribute('aria-checked')).toBe('mixed');
    fireEvent.click(box);
    expect(change).toHaveBeenCalledWith(true);
  });
});

describe('Button', () => {
  it('loading disables it; pill and status are accepted', () => {
    const { container } = render(<Button label="Go" loading pill status="online" />);
    const b = container.querySelector('button')!;
    expect(b.disabled).toBe(true);
    expect(b.getAttribute('data-loading')).toBe('true');
  });
  it('ignores an unknown status', () => {
    expect(() => render(<Button label="Go" status="weird" />)).not.toThrow();
  });
});

describe('Badge', () => {
  it('stays lower-case unless uppercase is set, and supports filled', () => {
    const a = render(<Badge label="Online" />);
    expect(a.container.firstElementChild!.className).not.toMatch(/uppercase/);
    cleanup();
    const b = render(<Badge label="Online" uppercase filled compact size="small" />);
    const cls = b.container.firstElementChild!.className;
    expect(cls).toMatch(/uppercase/);
    expect(cls).toMatch(/filled/);
  });
  it('becomes a button with a press listener', () => {
    const press = vi.fn();
    const { container } = render(<Badge label="Go" __events={{ press }} />);
    fireEvent.click(container.querySelector('button')!);
    expect(press).toHaveBeenCalled();
  });
  it('is not a button without one', () => {
    expect(render(<Badge label="Go" />).container.querySelector('button')).toBeNull();
  });
  it('carries a tooltip as its accessible name', () => {
    render(<Badge label="Hot" tooltip={{ title: 'Why', body: 'Over limit' }} />);
    expect(screen.getByRole('img', { name: 'Why. Over limit' })).toBeTruthy();
  });
  it('puts the icon after the label with iconPosition end', () => {
    const { container } = render(<Badge label="Next" icon="play" iconPosition="end" />);
    expect(container.firstElementChild!.lastElementChild!.tagName.toLowerCase()).toBe('svg');
  });
});

describe('Card', () => {
  it('passes compact, selected, pressed, truncateSubtitle, fillHeight and an icon', () => {
    const { container } = render(
      <CardHost title="T" subtitle="S" icon="cpu" compact selected pressed interactive truncateSubtitle fillHeight __events={{ press: () => {} }} />,
    );
    const root = container.querySelector('[role="button"]')!;
    expect(root.getAttribute('aria-pressed')).toBe('true');
    expect(root.className).toMatch(/compact/);
    expect(root.className).toMatch(/selected/);
    expect(root.className).toMatch(/fillHeight/);
    expect(root.querySelector('svg')).toBeTruthy();
  });
  it('does not announce pressed on a card that is not interactive', () => {
    const { container } = render(<CardHost title="T" pressed />);
    expect(container.querySelector('[aria-pressed]')).toBeNull();
  });
});

describe('Slider', () => {
  it('formats the value from a closed format plus a unit', () => {
    const { container } = render(<Slider value={42} min={0} max={100} label="Level" format="percent" />);
    expect(container.textContent).toContain('42%');
  });
  it('shows the range and the info affordance', () => {
    const { container } = render(<Slider value={1} min={0} max={10} label="L" orientation="stacked" showRange info="Explains it" unit="s" />);
    expect(container.textContent).toContain('10');
    expect(container.querySelector('button')).toBeTruthy();
  });
  it('ignores a malformed band', () => {
    expect(() => render(<Slider value={1} min={0} max={10} band={['a', 2]} />)).not.toThrow();
  });
});

describe('Select', () => {
  const opts = [
    { header: true, label: 'Group' },
    { value: 'a', label: 'Alpha', icon: 'cpu', description: 'First one' },
    { divider: true },
    { value: 'b', label: 'Beta', disabled: true },
  ];
  it('renders icon, description, header, divider and disabled rows in the menu', () => {
    render(<SelectHost value="a" options={opts} />);
    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByText('Group')).toBeTruthy();
    expect(screen.getByText('First one')).toBeTruthy();
    const beta = screen.getAllByRole('option').find((o) => o.textContent?.includes('Beta'))!;
    expect(beta.getAttribute('aria-disabled')).toBe('true');
  });
  it('fires change with the value string only for a choice', () => {
    const change = vi.fn();
    render(<SelectHost value="" options={opts} __events={{ change }} />);
    fireEvent.click(screen.getByRole('button'));
    fireEvent.click(screen.getAllByRole('option').find((o) => o.textContent?.includes('Alpha'))!);
    expect(change).toHaveBeenCalledWith('a');
  });
});

describe('ChipGroup', () => {
  const options = [{ key: 'a', label: 'A' }, { key: 'b', label: 'B', tooltip: 'Bee' }, { key: 'c', label: 'C', disabled: true }];
  it('single select keeps its radio behaviour', () => {
    const change = vi.fn();
    render(<ChipGroupHost value="a" options={options} __events={{ change }} />);
    fireEvent.click(screen.getByRole('radio', { name: 'B' }));
    expect(change).toHaveBeenCalledWith('b');
  });
  it('multiple toggles keys and reports the list in option order', () => {
    const change = vi.fn();
    render(<ChipGroupHost multiple value={['b']} options={options} wrap fullWidth ariaLabel="Pick" __events={{ change }} />);
    expect(screen.getByRole('group', { name: 'Pick' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'B' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'A' }));
    expect(change).toHaveBeenLastCalledWith(['a', 'b']);
    fireEvent.click(screen.getByRole('button', { name: 'B' }));
    // The first tap is still pending (value unchanged), so this one builds on it.
    expect(change).toHaveBeenLastCalledWith(['a']);
  });
  it('two quick taps inside one round trip both stick', () => {
    const change = vi.fn();
    render(<ChipGroupHost multiple value={[]} options={options} __events={{ change }} />);
    fireEvent.click(screen.getByRole('button', { name: 'B' }));
    fireEvent.click(screen.getByRole('button', { name: 'A' }));
    expect(change).toHaveBeenNthCalledWith(1, ['b']);
    expect(change).toHaveBeenNthCalledWith(2, ['a', 'b']);
  });
  it('takes the worker value again once it changes', () => {
    const change = vi.fn();
    const { rerender } = render(<ChipGroupHost multiple value={[]} options={options} __events={{ change }} />);
    fireEvent.click(screen.getByRole('button', { name: 'B' }));
    rerender(<ChipGroupHost multiple value={['a']} options={options} __events={{ change }} />);
    expect(screen.getByRole('button', { name: 'A' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'B' }).getAttribute('aria-pressed')).toBe('false');
  });
  it('group-level disabled disables every chip', () => {
    render(<ChipGroupHost multiple disabled value={[]} options={options} />);
    for (const b of screen.getAllByRole('button')) expect((b as HTMLButtonElement).disabled).toBe(true);
  });
  it('disables a chip', () => {
    render(<ChipGroupHost value="a" options={options} />);
    expect((screen.getByRole('radio', { name: 'C' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('Input', () => {
  it('sanitizes what is typed, reports the clean value, and marks invalid', () => {
    const input = vi.fn();
    const { container } = render(<Input sanitize="digits" invalid __events={{ input }} />);
    const el = container.querySelector('input')!;
    fireEvent.input(el, { target: { value: 'a1b2' } });
    expect(el.value).toBe('12');
    expect(input).toHaveBeenLastCalledWith('12');
    expect(el.getAttribute('aria-invalid')).toBe('true');
  });
  it('fires focus', () => {
    const focus = vi.fn();
    const { container } = render(<Input __events={{ focus }} />);
    fireEvent.focus(container.querySelector('input')!);
    expect(focus).toHaveBeenCalled();
  });
});

describe('Empty', () => {
  it('draws an action button that fires press, and the hero look', () => {
    const press = vi.fn();
    render(<EmptyHost title="Nothing" hero actionLabel="Add one" __events={{ press }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add one' }));
    expect(press).toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: 'Nothing' })).toBeTruthy();
  });
  it('has no button without actionLabel', () => {
    render(<EmptyHost title="Nothing" />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('Confirm', () => {
  it('shows bullets and a primary action that fires primary', () => {
    const primary = vi.fn();
    const confirm = vi.fn();
    render(
      <ConfirmHost open title="Sure?" message="m" bullets={['one', 'two', 3]} note="n" noteTone="warning" size="wide"
        primaryLabel="Save first" confirmLabel="Discard" __events={{ primary, confirm }} />,
    );
    expect(screen.getByText('one')).toBeTruthy();
    expect(screen.queryByText('3')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save first' }));
    expect(primary).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(confirm).toHaveBeenCalled();
  });
  it('hideConfirm leaves only Cancel', () => {
    render(<ConfirmHost open title="Done" message="m" hideConfirm cancelLabel="Close" />);
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Close']);
  });
});

describe('ViewHeader tabs', () => {
  it('passes a tab tooltip and aria label through the shared mapper', () => {
    render(<ViewHeaderHost title="T" activeTab="a" tabs={[{ key: 'a', label: 'A' }, { key: 'b', icon: 'cpu', ariaLabel: 'Bee tab' }]} />);
    expect(screen.getByRole('tab', { name: 'Bee tab' })).toBeTruthy();
  });
});

describe('Icon', () => {
  it('draws a known name tinted by tone', () => {
    const { container } = render(<Icon name="heart" tone="good" />);
    expect(container.querySelector('svg')).toBeTruthy();
    expect(container.querySelector('[data-unknown-icon]')).toBeNull();
  });
  it('warns and draws a visible placeholder for an unknown name in a dev build', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { container } = render(<Icon name="definitely-not-an-icon" />);
    expect(container.querySelector('[data-unknown-icon="true"]')).toBeTruthy();
    expect(warn).toHaveBeenCalled();
  });
  it('draws nothing for an absent name', () => {
    expect(render(<Icon />).container.querySelector('svg')).toBeNull();
  });
  it('picks a weather glyph from a code, day and night differing', () => {
    const day = render(<Icon weatherCode={0} />).container.innerHTML;
    cleanup();
    const night = render(<Icon weatherCode={0} night />).container.innerHTML;
    expect(day).toContain('<svg');
    expect(day).not.toBe(night);
  });
  it('lets the weather code win over a name', () => {
    const a = render(<Icon weatherCode={63} name="heart" />).container.innerHTML;
    cleanup();
    expect(a).toBe(render(<Icon weatherCode={63} />).container.innerHTML);
  });
});

describe('Text', () => {
  it('nests runs inline so mixed styles share one wrapping line (worker-shaped tree)', () => {
    const { container } = mount(el('ui-text', { size: 14 }, [
      tx('Today is '),
      el('ui-text', { weight: 'bold', tone: 'accent', value: 'sunny' }),
      tx(' and '),
      el('ui-text', { tone: 'text-dim', value: '24' }),
      el('ui-icon', { name: 'sun', size: 14 }),
    ]));
    const outer = container.firstElementChild as HTMLElement;
    expect(outer.tagName).toBe('SPAN');
    const inner = outer.querySelectorAll(':scope > span');
    expect(inner.length).toBe(2);
    expect((inner[0] as HTMLElement).style.fontWeight).toBe('700');
    expect(outer.querySelector(':scope > svg')).toBeTruthy();
    for (const n of [outer, ...Array.from(outer.querySelectorAll('span'))]) {
      expect((n as HTMLElement).style.display).toBe('');
    }
    expect(outer.textContent).toBe('Today is sunny and 24');
  });
  const digitCells = (c: HTMLElement) => c.querySelectorAll('[data-skin-part="digit"]').length;
  it('tabular with value draws each digit in a fixed cell and sets tabular figures', () => {
    const { container } = mount(el('ui-text', { value: '12:34', tabular: true }));
    expect(digitCells(container)).toBe(4);
    expect((container.firstElementChild as HTMLElement).style.fontVariantNumeric).toBe('tabular-nums');
    const drawn = Array.from(container.querySelectorAll('[data-skin-part="digit"]')).map((d) => d.lastElementChild!.textContent).join('');
    expect(drawn).toBe('1234');
  });
  it('tabular value reads as the plain string once the hidden sizer glyphs are dropped', () => {
    const { container } = mount(el('ui-text', { value: '00:00', tabular: true }));
    // Raw textContent carries one hidden sizer per digit; a text assertion must use visibleText.
    expect(container.textContent).toBe('0000:0000');
    expect(visibleText(container)).toBe('00:00');
  });
  it('tabular with children keeps font-variant-numeric and adds no cells', () => {
    const { container } = mount(el('ui-text', { tabular: true }, [tx('12:34')]));
    expect(digitCells(container)).toBe(0);
    expect((container.firstElementChild as HTMLElement).style.fontVariantNumeric).toBe('tabular-nums');
    expect(container.textContent).toBe('12:34');
  });
  it('tabular with mono or copyable adds no cells, so a serial number selects and copies cleanly', () => {
    for (const extra of [{ mono: true }, { copyable: true }, { mono: true, copyable: true }]) {
      const { container } = mount(el('ui-text', { value: 'AB-1234-5678', tabular: true, ...extra }));
      expect(digitCells(container)).toBe(0);
      expect(container.textContent).toBe('AB-1234-5678');
      expect((container.firstElementChild as HTMLElement).style.fontVariantNumeric).toBe('tabular-nums');
      cleanup();
    }
  });
  it('tabular off leaves plain text', () => {
    const { container } = mount(el('ui-text', { value: '12:34' }));
    expect(digitCells(container)).toBe(0);
    expect((container.firstElementChild as HTMLElement).style.fontVariantNumeric).toBe('');
  });
  it('maxLines clamps with an ellipsis box; one line is nowrap', () => {
    const three = render(<Text value="long" maxLines={3} />).container.firstElementChild as HTMLElement;
    expect(three.getAttribute('style')).toMatch(/-webkit-line-clamp:\s*3/);
    expect(three.style.overflow).toBe('hidden');
    cleanup();
    const one = render(<Text value="long" maxLines={1} />).container.firstElementChild as HTMLElement;
    expect(one.style.whiteSpace).toBe('nowrap');
    expect(one.style.textOverflow).toBe('ellipsis');
  });
  it('ignores a bad maxLines', () => {
    const el = render(<Text value="x" maxLines={0} />).container.firstElementChild as HTMLElement;
    expect(el.getAttribute('style') ?? '').not.toMatch(/line-clamp/);
  });
  it('fit scales a value line to its box', () => {
    const { container } = mount(el('ui-text', { value: 'A long title', fit: true, size: 20 }));
    const box = container.firstElementChild as HTMLElement;
    expect(box.style.fontSize).toBe('20px');
    expect(box.firstElementChild!.textContent).toBe('A long title');
    expect((box.firstElementChild as HTMLElement).style.transform).toMatch(/scale/);
  });
  it('fit with children is ignored and warns once in a dev build', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { container } = mount(el('ui-text', { fit: true }, [tx('child text')]));
    expect(container.firstElementChild!.querySelector('span')).toBeNull();
    expect(container.textContent).toBe('child text');
    expect(warn.mock.calls.filter((c) => String(c[0]).includes('fit')).length).toBeLessThanOrEqual(1);
  });
  it('maxLines above one wins over fit', () => {
    const { container } = mount(el('ui-text', { value: 'wrapped', fit: true, maxLines: 2 }));
    const node = container.firstElementChild as HTMLElement;
    expect(node.getAttribute('style')).toMatch(/line-clamp/);
    expect(node.querySelector('span')).toBeNull();
  });
  it('a link run opens an https url through the app-tagged route', async () => {
    const { container } = render(
      <SdkAppIdContext.Provider value="com.example.app"><Text href="https://example.com/x" value="docs" /></SdkAppIdContext.Provider>,
    );
    const link = container.querySelector('[role="link"]') as HTMLElement;
    expect(link.tabIndex).toBe(0);
    fireEvent.click(link);
    await vi.waitFor(() => expect(postService).toHaveBeenCalledWith('/system/open-url', { url: 'https://example.com/x', appId: 'com.example.app' }));
  });
  it('a link run answers Enter', async () => {
    const { container } = render(<Text href="https://example.com/" value="docs" />);
    fireEvent.keyDown(container.querySelector('[role="link"]')!, { key: 'Enter' });
    await vi.waitFor(() => expect(postService).toHaveBeenCalledTimes(1));
  });
  it('is not a link for anything but https', () => {
    for (const href of ['http://example.com', 'javascript:alert(1)', '/relative', 'data:text/html,x']) {
      const { container } = render(<Text href={href} value="no" />);
      expect(container.querySelector('[role="link"]')).toBeNull();
      cleanup();
    }
    expect(postService).not.toHaveBeenCalled();
  });
});
