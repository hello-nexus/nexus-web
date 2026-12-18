import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UseProfilesResult } from '../../hooks/useProfiles';
import { ProfileDropdown } from '../../components/common/ProfileDropdown/ProfileDropdown';
import { AssistSessionChip } from '../AssistSessionChip';
import { CaptionButtons } from '../CaptionButtons';
import { NEXUS_WINDOW_ACTIONS, postResizeStart, postWindowAction, postWindowDragStart } from '../windowActions';
import { ACTOR_HEADER, getInputSource, markRepInput, startAttribution } from './attribution';
import { createReplayer, type Replayer } from './replay';

vi.mock('../../lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const endSession = vi.fn();
vi.mock('../../sandbox/supportAssistClient', () => ({ endSupportAssistSession: () => endSession(getInputSource()) }));
vi.mock('../assistHostStatus', () => ({
  useAssistHostStatus: () => ({ state: 'active_connected', brandName: 'iBUYPOWER', repDisplayName: 'Jane D.' }),
  refreshAssistHostStatus: () => {},
}));

const MOD_ALT = 1;
const MOD_CTRL = 2;

let hit: Element | null = null;
const click = (r: Replayer, el: Element) => {
  hit = el;
  r.handle({ kind: 'down', x: 5, y: 5 });
  r.handle({ kind: 'up', x: 5, y: 5 });
  r.handle({ kind: 'click', x: 5, y: 5 });
};
const key = (r: Replayer, k: string, mods?: number) => {
  r.handle({ kind: 'keydown', key: k, mods });
  r.handle({ kind: 'keyup', key: k, mods });
};

const profiles = {
  profiles: [{ id: 'a', name: 'Gaming', createdAt: '', updatedAt: '' }],
  activeId: 'a',
  libraryDecisionAccountId: null,
  libraryRestorePending: false,
  forAccountId: null,
  switchProfile: vi.fn(),
  createProfile: vi.fn(),
  renameProfile: vi.fn(),
  deleteProfile: vi.fn(),
  exportProfile: vi.fn(),
  importProfile: vi.fn(),
  reorderProfiles: vi.fn(),
  refresh: vi.fn(),
  loading: false,
} as unknown as UseProfilesResult;

describe('rep input and the window, the session badge and the account menu', () => {
  let replayer: Replayer;
  let stop: () => void;
  const hostMessages = vi.fn();
  const trusted = new WeakSet<Event>();

  beforeEach(() => {
    document.body.innerHTML = '';
    document.elementFromPoint = () => hit;
    // jsdom lays nothing out; Tab only visits elements with a box.
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
    vi.stubGlobal('chrome', { webview: { postMessage: hostMessages } });
    stop = startAttribution({ isTrusted: (e) => trusted.has(e) });
    replayer = createReplayer();
  });
  afterEach(() => {
    replayer.destroy();
    stop();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    hostMessages.mockReset();
    endSession.mockReset();
  });

  function renderChrome() {
    render(
      <>
        <AssistSessionChip />
        <CaptionButtons />
        <ProfileDropdown profiles={profiles} onPreferencesChanged={vi.fn()} onNavigateSettings={vi.fn()} variant="avatar" />
        <button type="button">open page</button>
      </>,
    );
  }

  it('drops a rep click on minimize, maximize and close', () => {
    renderChrome();
    for (const name of ['app.window.minimize', 'app.window.maximize', 'app.window.close']) {
      act(() => click(replayer, screen.getByRole('button', { name })));
    }
    expect(hostMessages).not.toHaveBeenCalled();

    // The customer's own click still reaches the host.
    const down = new MouseEvent('pointerdown', { bubbles: true });
    trusted.add(down);
    window.dispatchEvent(down);
    fireEvent.click(screen.getByRole('button', { name: 'app.window.close' }));
    expect(hostMessages).toHaveBeenCalledWith(NEXUS_WINDOW_ACTIONS.close);
  });

  it('refuses every window action while the rep is the source, whatever control sent it', () => {
    markRepInput();
    postWindowAction(NEXUS_WINDOW_ACTIONS.close);
    postWindowAction(NEXUS_WINDOW_ACTIONS.minimize);
    postWindowAction(NEXUS_WINDOW_ACTIONS.toggleMaximize);
    postResizeStart('nexus:resize-left');
    postWindowDragStart();
    expect(hostMessages).not.toHaveBeenCalled();
  });

  it('keeps the rep out of the session badge by click and by keyboard', () => {
    renderChrome();
    const badge = screen.getByRole('button', { name: /assist.chip.label/ });
    act(() => click(replayer, badge));
    expect(screen.queryByRole('menu')).toBeNull();

    act(() => {
      for (let i = 0; i < 6; i++) {
        key(replayer, 'Tab');
        key(replayer, 'Enter');
        key(replayer, ' ');
      }
    });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(endSession).not.toHaveBeenCalled();
  });

  it('keeps the rep out of the account menu, which stays visible', () => {
    renderChrome();
    const trigger = screen.getByRole('button', { name: /profile.label/ });
    act(() => click(replayer, trigger));
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: /profile.create/ })).toBeNull();
  });

  it('never lands rep Tab focus on a blocked control, and rep keys never reach the window', () => {
    renderChrome();
    const blocked = [
      screen.getByRole('button', { name: /assist.chip.label/ }),
      screen.getByRole('button', { name: 'app.window.close' }),
      screen.getByRole('button', { name: /profile.label/ }),
    ];
    act(() => {
      for (let i = 0; i < 8; i++) {
        key(replayer, 'Tab');
        expect(blocked).not.toContain(document.activeElement);
      }
      key(replayer, 'F4', MOD_ALT);
      key(replayer, 'w', MOD_CTRL);
      key(replayer, 'Escape');
    });
    expect(hostMessages).not.toHaveBeenCalled();
  });

  it("keeps a customer click the customer's own when the rep pointer moves during the press", async () => {
    renderChrome();
    const customerClick = (el: Element) => {
      const down = new MouseEvent('pointerdown', { bubbles: true });
      trusted.add(down);
      el.dispatchEvent(down);
      hit = screen.getByRole('button', { name: 'open page' });
      act(() => replayer.handle({ kind: 'move', x: 10, y: 10 }));
      expect(getInputSource()).toBe('rep');
      const up = new MouseEvent('click', { bubbles: true });
      trusted.add(up);
      act(() => { el.dispatchEvent(up); });
    };

    customerClick(screen.getByRole('button', { name: 'app.window.close' }));
    expect(hostMessages).toHaveBeenCalledWith(NEXUS_WINDOW_ACTIONS.close);

    customerClick(screen.getByRole('button', { name: /assist.chip.label/ }));
    customerClick(screen.getByRole('menuitem', { name: /assist.host.action.endSession/ }));
    await act(async () => {});
    expect(endSession).toHaveBeenCalledWith('customer');

    // The reviewer's probe: a fetch sent from the customer's click carries no rep header.
    const sent: Array<string | null> = [];
    const base = window.fetch;
    stop();
    window.fetch = ((_i: RequestInfo | URL, init?: RequestInit) => {
      sent.push(new Headers(init?.headers).get(ACTOR_HEADER));
      return Promise.resolve(new Response('{}'));
    }) as typeof window.fetch;
    stop = startAttribution({ isTrusted: (e) => trusted.has(e) });
    const end = document.createElement('button');
    end.addEventListener('click', () => { void fetch('/assist/session/end', { method: 'POST' }); });
    document.body.appendChild(end);
    customerClick(end);
    stop();
    window.fetch = base;
    stop = () => {};
    expect(sent).toEqual([null]);
  });

  it('drops rep Enter and Space on a window button the customer left focused', () => {
    renderChrome();
    const close = screen.getByRole('button', { name: 'app.window.close' });
    close.focus();
    act(() => {
      key(replayer, 'Enter');
      key(replayer, ' ');
    });
    expect(hostMessages).not.toHaveBeenCalled();
  });
});
