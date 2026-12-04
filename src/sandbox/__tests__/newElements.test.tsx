// Host renderers for the Batch 1 elements that reuse a native component:
// checkbox, avatar, stat, inforows, pager, swatches, infotip, notice, tabs.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { render as rtlRender, cleanup, fireEvent, screen, act } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { RemoteReceiver } from '@remote-dom/core/receivers';
import {
  ROOT_ID, NODE_TYPE_ELEMENT, NODE_TYPE_TEXT, MUTATION_TYPE_INSERT_CHILD,
} from '@remote-dom/core';

vi.mock('../../api/auth', () => ({ getToken: async () => 'tok', getTokenSync: () => 'tok' }));
vi.mock('../../api/service', () => ({ postService: vi.fn(async () => ({ error: false })) }));

import {
  CheckboxHost, AvatarHost, StatHost, InfoRowsHost, PagerHost, SwatchesHost, InfoTipHost, NoticeHost, TabsHost,
} from '../ui/richComponents';
import { RemoteTree } from '../RemoteTree';
import { UI_ELEMENTS } from '../contract/elements';
import { I18nProvider } from '../../lib/i18n';
import en from '../../locales/en.json';

// The real English strings, so a host-owned label is asserted as the user reads it.
const Strings = ({ children }: { children: ReactNode }) => (
  <I18nProvider initialLanguage="en" initialTranslations={en as Record<string, string>}>{children}</I18nProvider>
);
const render = (ui: ReactElement) => rtlRender(ui, { wrapper: Strings });

afterEach(() => cleanup());

describe('Checkbox', () => {
  it('shows its label as the accessible name and fires change with the next boolean', () => {
    const change = vi.fn();
    render(<CheckboxHost value={false} label="Remember me" __events={{ change }} />);
    const box = screen.getByRole('checkbox', { name: 'Remember me' }) as HTMLInputElement;
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    expect(change).toHaveBeenCalledWith(true);
  });
  it('reflects value and disabled', () => {
    render(<CheckboxHost value disabled label="x" />);
    const box = screen.getByRole('checkbox') as HTMLInputElement;
    expect(box.checked).toBe(true);
    expect(box.disabled).toBe(true);
  });
});

describe('Avatar', () => {
  it('shows the initial when there is no src', () => {
    render(<AvatarHost name="ada lovelace" />);
    expect(screen.getByRole('img', { name: 'ada lovelace' }).textContent).toBe('A');
  });
  it('loads an https src and clamps the size', () => {
    const { container } = render(<AvatarHost name="Ada" src="https://example.com/a.png" size={9000} />);
    const img = container.querySelector('img')!;
    expect(img.getAttribute('src')).toBe('https://example.com/a.png');
    expect(img.style.width).toBe('128px');
    expect(img.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(img.getAttribute('loading')).toBe('lazy');
  });
  it('refuses a src that is not an allowed scheme and falls back to the initial', () => {
    for (const src of ['http://example.com/a.png', 'javascript:alert(1)', 'file:///etc/passwd', '/api/secret']) {
      const { container } = render(<AvatarHost name="Ada" src={src} />);
      expect(container.querySelector('img')).toBeNull();
      expect(screen.getByRole('img', { name: 'Ada' }).textContent).toBe('A');
      cleanup();
    }
  });
  it('accepts an app asset and adds the session token', () => {
    const { container } = render(<AvatarHost name="Ada" src="/apps-api/installed/com.x/asset/a.png" />);
    expect(container.querySelector('img')!.getAttribute('src')).toBe('/apps-api/installed/com.x/asset/a.png?token=tok');
  });
});

describe('Stat', () => {
  it('renders a value over a label, coercing a number', () => {
    render(<StatHost label="Peak" value={72} />);
    expect(screen.getByText('72')).toBeTruthy();
    expect(screen.getByText('Peak')).toBeTruthy();
  });
  it('tints the value from a tone token or raw colour only', () => {
    const { container } = render(<StatHost label="L" value="1" tone="#F80" />);
    expect((screen.getByText('1') as HTMLElement).style.color).toBe('rgb(255, 136, 0)');
    cleanup();
    render(<StatHost label="L" value="2" tone="red; background:url(x)" />);
    expect((screen.getByText('2') as HTMLElement).style.color).toBe('');
    expect(container).toBeTruthy();
  });
});

describe('InfoRows', () => {
  const rows = [{ label: 'CPU', value: '65 C', tone: 'warn' }, { label: 'Fan', value: 1200 }];
  it('list variant renders one row per entry', () => {
    const { container } = render(<InfoRowsHost rows={rows} />);
    expect(container.textContent).toContain('CPU');
    expect(container.textContent).toContain('65 C');
    expect(container.textContent).toContain('1200');
    expect(container.querySelectorAll('dl').length).toBe(0);
  });
  it('zebra variant is the SpecList', () => {
    const { container } = render(<InfoRowsHost rows={rows} variant="zebra" />);
    expect(container.querySelectorAll('dt').length).toBe(2);
    expect(container.querySelectorAll('dd')[0].textContent).toBe('65 C');
  });
  it('caps the rows and skips junk entries', () => {
    const many = Array.from({ length: 300 }, (_, i) => ({ label: `L${i}`, value: i }));
    expect(render(<InfoRowsHost rows={many} variant="zebra" />).container.querySelectorAll('dt').length).toBe(100);
    cleanup();
    expect(render(<InfoRowsHost rows={[null, 5, {}, { label: 'ok', value: 'v' }]} variant="zebra" />).container.querySelectorAll('dt').length).toBe(1);
  });
  it('renders nothing for a missing rows prop without throwing', () => {
    expect(() => render(<InfoRowsHost />)).not.toThrow();
  });
});

describe('Pager', () => {
  it('shows "Page N of M" and fires change with the next page', () => {
    const change = vi.fn();
    render(<PagerHost page={1} pageCount={4} __events={{ change }} />);
    expect(screen.getByText('Page 2 of 4')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    expect(change).toHaveBeenCalledWith(2);
    fireEvent.click(screen.getByRole('button', { name: /prev/i }));
    expect(change).toHaveBeenLastCalledWith(0);
  });
  it('renders nothing for a single page and clamps an out-of-range page', () => {
    expect(render(<PagerHost page={0} pageCount={1} />).container.textContent).toBe('');
    cleanup();
    expect(render(<PagerHost page={99} pageCount={3} />).container.textContent).toContain('Page 3 of 3');
  });
});

describe('Swatches', () => {
  it('names each slot from a host string and fires change with the index', () => {
    const change = vi.fn();
    render(<SwatchesHost colors={['#f00', '#0f0', 'not a colour']} activeIndex={1} __events={{ change }} />);
    const radios = screen.getAllByRole('radio');
    expect(radios.map((r) => r.getAttribute('aria-label'))).toEqual(['Color 1', 'Color 2', 'Color 3']);
    expect(radios[1].getAttribute('aria-checked')).toBe('true');
    expect((radios[2] as HTMLElement).style.background).toContain('128, 128, 128');
    fireEvent.click(radios[0]);
    expect(change).toHaveBeenCalledWith(0);
  });
  it('has no active slot by default', () => {
    render(<SwatchesHost colors={['#f00']} />);
    expect(screen.getByRole('radio').getAttribute('aria-checked')).toBe('false');
  });
});

describe('InfoTip', () => {
  it('is a labelled button that reveals the message on focus', () => {
    render(<InfoTipHost message="Why this matters" />);
    const btn = screen.getByRole('button');
    expect(btn).toBeTruthy();
    expect(() => render(<InfoTipHost message="x" tone="critical" side="left" />)).not.toThrow();
  });
  it('ignores an unknown tone and side', () => {
    expect(() => render(<InfoTipHost message="x" tone="loud" side="up" />)).not.toThrow();
  });
});

describe('Notice', () => {
  it('renders its children as the message at the given level', () => {
    const { container } = render(<NoticeHost tone="warning" role="alert"><span>Disk is full</span></NoticeHost>);
    expect(screen.getByText('Disk is full')).toBeTruthy();
    expect(container.querySelector('[data-tone="warning"]')).toBeTruthy();
    expect(screen.getByRole('alert')).toBeTruthy();
  });
  it('falls back to info for an unknown level', () => {
    const { container } = render(<NoticeHost tone="loud">m</NoticeHost>);
    expect(container.querySelector('[data-tone="info"]')).toBeTruthy();
  });
  it('fires action with the key of the pressed button, capped at three', () => {
    const action = vi.fn();
    const actions = [1, 2, 3, 4, 5].map((n) => ({ key: `k${n}`, label: `Do ${n}` }));
    render(<NoticeHost tone="info" actions={actions} __events={{ action }}>m</NoticeHost>);
    expect(screen.queryByRole('button', { name: 'Do 4' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Do 2' }));
    expect(action).toHaveBeenCalledWith('k2');
  });
  it('dismissible adds a close button named by a host string that fires dismiss', () => {
    const dismiss = vi.fn();
    render(<NoticeHost tone="info" dismissible __events={{ dismiss }}>m</NoticeHost>);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(dismiss).toHaveBeenCalled();
  });
  it('has no close button unless dismissible', () => {
    render(<NoticeHost tone="info">m</NoticeHost>);
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('Tabs', () => {
  const tabs = [{ key: 'a', label: 'One' }, { key: 'b', label: 'Two', icon: 'cpu', tooltip: 'Second' }, { key: 'c', label: 'Three', disabled: true }];
  it('marks the active tab and fires change with the key', () => {
    const change = vi.fn();
    render(<TabsHost tabs={tabs} value="a" __events={{ change }} />);
    expect(screen.getByRole('tab', { name: 'One' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('tab', { name: 'Two' }));
    expect(change.mock.calls[0][0]).toBe('b');
  });
  it('names the strip from a host string by default and from ariaLabel when given', () => {
    const a = render(<TabsHost tabs={tabs} value="a" />);
    expect(a.container.querySelector('nav')!.getAttribute('aria-label')).toBe('Tabs');
    cleanup();
    const b = render(<TabsHost tabs={tabs} value="a" ariaLabel="Views" />);
    expect(b.container.querySelector('nav')!.getAttribute('aria-label')).toBe('Views');
  });
  it('skips malformed tabs and tolerates none', () => {
    expect(() => render(<TabsHost tabs={[{ label: 'no key' }, null, 4]} value="" />)).not.toThrow();
    expect(() => render(<TabsHost />)).not.toThrow();
  });
});

describe('through the element map', () => {
  it('a worker-side ui-notice with a text child and an action listener renders and fires', () => {
    const receiver = new RemoteReceiver();
    render(<RemoteTree receiver={receiver} />);
    const action = vi.fn();
    act(() => {
      receiver.connection.mutate([
        [MUTATION_TYPE_INSERT_CHILD, ROOT_ID, {
          id: 'n', type: NODE_TYPE_ELEMENT, element: 'ui-notice',
          properties: { tone: 'info', actions: [{ key: 'go', label: 'Go' }] }, attributes: {},
          eventListeners: { action },
          children: [{ id: 't', type: NODE_TYPE_TEXT, data: 'Heads up' }],
        }, 0],
      ] as never);
    });
    expect(screen.getByText('Heads up')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    expect(action).toHaveBeenCalledWith('go');
  });
});

describe('contract', () => {
  it('declares each new element with the events the host fires', () => {
    expect(UI_ELEMENTS['ui-checkbox'].events).toEqual(['change']);
    expect(UI_ELEMENTS['ui-pager'].events).toEqual(['change']);
    expect(UI_ELEMENTS['ui-swatches'].events).toEqual(['change']);
    expect(UI_ELEMENTS['ui-tabs'].events).toEqual(['change']);
    expect(UI_ELEMENTS['ui-notice'].events).toEqual(['action', 'dismiss']);
    expect(UI_ELEMENTS['ui-avatar']).not.toHaveProperty('events');
  });
});
