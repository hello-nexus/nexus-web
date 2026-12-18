import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PanelWidget } from '../../panel/types';
import { WebViewSettings } from '../../panel/widgets/web-view/WebViewSettings';
import { ACTOR_HEADER, actorHeaders, markRepInput, saveActor, startAttribution } from './attribution';
import { createReplayer, type Replayer } from './replay';

let hit: Element | null = null;
const click = (r: Replayer) => { r.handle({ kind: 'down', x: 5, y: 5 }); r.handle({ kind: 'up', x: 5, y: 5 }); r.handle({ kind: 'click', x: 5, y: 5 }); };

describe('rep input and Web View settings', () => {
  let replayer: Replayer;
  let stop: () => void;
  const trusted = new WeakSet<Event>();

  beforeEach(() => {
    document.body.innerHTML = '';
    document.elementFromPoint = () => hit;
    stop = startAttribution({ isTrusted: (e) => trusted.has(e) });
    replayer = createReplayer();
  });
  afterEach(() => { replayer.destroy(); stop(); });

  it('lets the rep neither type a Web View address nor turn on microphone and camera access', () => {
    const widget = { id: 'w1', type: 'web-view', size: '4x4', config: { url: 'https://example.com/' } } as PanelWidget;
    const onUpdate = vi.fn();
    render(<WebViewSettings widget={widget} onUpdate={onUpdate} onResize={() => {}} surface="phone" />);
    const field = screen.getByDisplayValue('https://example.com/') as HTMLInputElement;
    hit = field;
    click(replayer);
    expect(document.activeElement).not.toBe(field);
    act(() => { replayer.handle({ kind: 'text', text: 'evil.example' }); });

    const down = new MouseEvent('pointerdown', { bubbles: true });
    trusted.add(down);
    act(() => { document.body.dispatchEvent(down); field.blur(); });

    hit = screen.getByRole('switch', { name: 'panel.widget.web-view.settings.media' });
    click(replayer);

    expect(field.value).toBe('https://example.com/');
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('keeps a save the rep scheduled marked after the session ends', () => {
    markRepInput();
    const scheduled = saveActor();
    stop();
    expect(saveActor(scheduled)).toBe('rep');
    expect(actorHeaders(saveActor(scheduled))).toEqual({ [ACTOR_HEADER]: 'rep' });
    expect(actorHeaders(saveActor())).toBeUndefined();
  });
});
