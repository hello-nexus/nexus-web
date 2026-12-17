import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { PanelLayout } from '../../../panel/types';
import { PanelEmbedFrame } from './PanelEmbedFrame';

// Focus inside the preview keeps Cmd/Ctrl+Z from this window; the frame hands those keys over.

const layout: PanelLayout = { layoutSchemaVersion: 2, surface: 'y70', pages: [{ id: 'p1', widgets: [] }] };

function mount() {
  const view = render(
    <PanelEmbedFrame
      surface="y70"
      layout={layout}
      theme={{} as never}
      themeMode="dark"
      selectedWidgetId={null}
      onLayoutChange={() => {}}
      onWidgetClicked={() => {}}
      onBackgroundClicked={() => {}}
    />,
  );
  const frame = view.container.querySelector('iframe') as HTMLIFrameElement;
  return { view, frame };
}

const ready = (frame: HTMLIFrameElement) => act(() => {
  window.dispatchEvent(new MessageEvent('message', { data: { type: 'simulator/ready' }, origin: window.location.origin, source: frame.contentWindow }));
});
const press = (win: Window, init: KeyboardEventInit, target?: EventTarget) => act(() => {
  (target ?? win).dispatchEvent(new (win as unknown as typeof globalThis).KeyboardEvent('keydown', { code: 'KeyZ', bubbles: true, cancelable: true, ...init }));
});

describe('PanelEmbedFrame key relay', () => {
  const seen: KeyboardEvent[] = [];
  const spy = (e: Event) => seen.push(e as KeyboardEvent);
  afterEach(() => { seen.length = 0; document.removeEventListener('keydown', spy); });

  it('hands Ctrl+Z and Ctrl+Shift+Z from the preview to the parent document once the frame is ready', () => {
    const { frame } = mount();
    document.addEventListener('keydown', spy);
    const win = frame.contentWindow!;
    press(win, { ctrlKey: true });
    expect(seen).toHaveLength(0);
    ready(frame);
    press(win, { ctrlKey: true });
    press(win, { ctrlKey: true, shiftKey: true });
    expect(seen.map(e => [e.code, e.ctrlKey, e.shiftKey])).toEqual([['KeyZ', true, false], ['KeyZ', true, true]]);
  });

  it('leaves other keys and text fields in the preview alone', () => {
    const { frame } = mount();
    document.addEventListener('keydown', spy);
    ready(frame);
    const win = frame.contentWindow!;
    press(win, { code: 'KeyA', ctrlKey: true });
    press(win, {});
    // A key typed in a field of the preview: the event names the field as its target.
    const typed = new (win as unknown as typeof globalThis).KeyboardEvent('keydown', { code: 'KeyZ', ctrlKey: true, bubbles: true, cancelable: true });
    Object.defineProperty(typed, 'target', { value: win.document.createElement('input') });
    act(() => { win.dispatchEvent(typed); });
    expect(seen).toHaveLength(0);
  });

  it('stops relaying when the frame unmounts', () => {
    const { view, frame } = mount();
    document.addEventListener('keydown', spy);
    ready(frame);
    const win = frame.contentWindow!;
    view.unmount();
    press(win, { ctrlKey: true });
    expect(seen).toHaveLength(0);
  });

  it('forwards simulator/widget-clicked for docked widgets', () => {
    const dockedWidget = { id: 'dock-deck', type: 'deck', size: '4x1' as const, col: 2, row: 2 };
    const dockedLayout: PanelLayout = {
      layoutSchemaVersion: 2,
      surface: 'monitor',
      pages: [{ id: 'p1', widgets: [] }],
      docked: [dockedWidget],
    };
    const clicked: unknown[] = [];
    const view = render(
      <PanelEmbedFrame
        surface="monitor"
        layout={dockedLayout}
        theme={{} as never}
        themeMode="dark"
        selectedWidgetId={null}
        onLayoutChange={() => {}}
        onWidgetClicked={w => clicked.push(w)}
        onBackgroundClicked={() => {}}
        screenOn={true}
        showPanel={true}
      />,
    );
    const frame = view.container.querySelector('iframe') as HTMLIFrameElement;
    act(() => {
      window.dispatchEvent(new MessageEvent('message', {
        data: { type: 'simulator/widget-clicked', widgetId: 'dock-deck' },
        origin: window.location.origin,
        source: frame.contentWindow,
      }));
    });
    expect(clicked).toEqual([dockedWidget]);
  });
});
