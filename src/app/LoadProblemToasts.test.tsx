import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LoadProblem } from '../api/loadProblems';

const state = vi.hoisted(() => ({ translated: true }));
const getLoadProblems = vi.fn();
const dismissLoadProblem = vi.fn(() => Promise.resolve({ error: false, msg: 'Ok' }));
vi.mock('../api/loadProblems', async importOriginal => ({
  ...(await importOriginal<typeof import('../api/loadProblems')>()),
  getLoadProblems: () => getLoadProblems(),
  dismissLoadProblem: (id: string) => dismissLoadProblem(id),
}));

// Interpolation-aware t() so assertions can verify the problem's fields land.
vi.mock('../lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) => {
      if (!state.translated) return key;
      let text = `t:${key}`;
      if (params) for (const [k, v] of Object.entries(params)) text += ` ${k}=${v}`;
      return text;
    },
  }),
}));

import { LoadProblemToasts } from './LoadProblemToasts';
import { ToastProvider } from '../components/common/Toast/Toast';
import { MultiplexContext, type MultiplexContextValue } from '../hooks/useMultiplexSocket';
import { LOAD_PROBLEMS_TOPIC } from '../api/loadProblems';

function renderWithMultiplex() {
  const listeners = new Map<string, Set<(data: unknown) => void>>();
  const ctx = {
    subscribe: (topic: string, listener: (data: unknown) => void) => {
      if (!listeners.has(topic)) listeners.set(topic, new Set());
      listeners.get(topic)!.add(listener);
    },
    unsubscribe: (topic: string, listener: (data: unknown) => void) => {
      listeners.get(topic)?.delete(listener);
    },
    connected: true,
    transport: 'lan',
  } as unknown as MultiplexContextValue;

  const view = render(
    <MultiplexContext.Provider value={ctx}>
      <ToastProvider>
        <LoadProblemToasts />
      </ToastProvider>
    </MultiplexContext.Provider>,
  );
  const emit = () => {
    act(() => {
      for (const listener of listeners.get(LOAD_PROBLEMS_TOPIC) ?? []) listener({ revision: 1 });
    });
  };
  return { ...view, emit };
}

const sectionsProblem: LoadProblem = {
  id: 'a1', file: 'settings.json', sections: ['theme', 'lighting'], keptPath: '/data/settings.json.corrupt-20261205-101010', at: 1,
};

describe('LoadProblemToasts', () => {
  beforeEach(() => {
    getLoadProblems.mockReset();
    dismissLoadProblem.mockClear();
    state.translated = true;
  });

  it('says a damaged file went back to its last good copy, naming where the damaged one is kept', async () => {
    getLoadProblems.mockResolvedValue({ error: false, msg: 'Ok', problems: [
      { id: 'r1', file: 'profiles.json', sections: [], keptPath: '/data/profiles.json.corrupt-1', at: 1, restored: true },
    ] });
    renderWithMultiplex();

    expect(await screen.findByText('t:loadProblems.restoredTitle')).toBeTruthy();
    expect(screen.getByText('t:loadProblems.restored file=profiles.json path=/data/profiles.json.corrupt-1')).toBeTruthy();
  });

  it('says an app went back to its last good save rather than starting over', async () => {
    getLoadProblems.mockResolvedValue({ error: false, msg: 'Ok', problems: [
      { id: 'r2', file: 'save.json', sections: [], keptPath: '/data/.kept/save.json.corrupt-1', at: 1, appId: 'com.test.app', appName: 'Aquarium', restored: true },
    ] });
    renderWithMultiplex();

    expect(await screen.findByText('t:loadProblems.appRestoredTitle app=Aquarium')).toBeTruthy();
    expect(screen.getByText('t:loadProblems.appRestored path=/data/.kept/save.json.corrupt-1')).toBeTruthy();
    expect(screen.queryByText(/appTitle/)).toBeNull();
  });

  it('names the file, the reset sections and where the original is kept, then dismisses the problem', async () => {
    getLoadProblems.mockResolvedValue({ error: false, msg: 'Ok', problems: [sectionsProblem] });
    renderWithMultiplex();

    expect(await screen.findByText('t:loadProblems.title')).toBeTruthy();
    expect(screen.getByText(
      't:loadProblems.sections file=settings.json sections=theme, lighting path=/data/settings.json.corrupt-20261205-101010',
    )).toBeTruthy();
    await waitFor(() => expect(dismissLoadProblem).toHaveBeenCalledWith('a1'));
  });

  it('uses the whole-file wording when no section was kept apart', async () => {
    getLoadProblems.mockResolvedValue({
      error: false, msg: 'Ok', problems: [{ id: 'b2', file: 'profiles.json', sections: [], keptPath: '/data/profiles.json.corrupt-1', at: 2 }],
    });
    renderWithMultiplex();

    expect(await screen.findByText('t:loadProblems.file file=profiles.json path=/data/profiles.json.corrupt-1')).toBeTruthy();
  });

  it('uses the no-copy sentences when no copy of the original could be made', async () => {
    getLoadProblems.mockResolvedValue({
      error: false, msg: 'Ok',
      problems: [
        { id: 'c3', file: 'profiles.json', sections: [], keptPath: null, at: 3 },
        { id: 'd4', file: 'settings.json', sections: ['theme'], keptPath: null, at: 4 },
      ],
    });
    renderWithMultiplex();

    expect(await screen.findByText('t:loadProblems.fileNoCopy file=profiles.json')).toBeTruthy();
    expect(screen.getByText('t:loadProblems.sectionsNoCopy file=settings.json sections=theme')).toBeTruthy();
  });

  it('names an app whose save was moved aside, says it started over and where the original is kept', async () => {
    getLoadProblems.mockResolvedValue({
      error: false, msg: 'Ok',
      problems: [
        { id: 'e5', file: 'save.json', sections: [], keptPath: '/data/.kept/p1/com.acme.fish/save.json.corrupt-1', at: 5, appId: 'com.acme.fish', appName: 'Aquarium' },
        { id: 'f6', file: 'save.json', sections: [], keptPath: '/data/.kept/p1/com.acme.gone/save.json.corrupt-2', at: 6, appId: 'com.acme.gone', appName: null },
      ],
    });
    renderWithMultiplex();

    expect(await screen.findByText('t:loadProblems.appTitle app=Aquarium')).toBeTruthy();
    expect(screen.getByText('t:loadProblems.app path=/data/.kept/p1/com.acme.fish/save.json.corrupt-1')).toBeTruthy();
    expect(screen.getByText('t:loadProblems.appTitle app=com.acme.gone')).toBeTruthy();
    expect(screen.queryByText('t:loadProblems.title')).toBeNull();
  });

  it('says an app save with no copy was left in place', async () => {
    getLoadProblems.mockResolvedValue({
      error: false, msg: 'Ok',
      problems: [{ id: 'g7', file: 'save.json', sections: [], keptPath: null, at: 7, appId: 'com.acme.fish', appName: 'Aquarium' }],
    });
    renderWithMultiplex();

    expect(await screen.findByText('t:loadProblems.appNoCopyTitle app=Aquarium')).toBeTruthy();
    expect(screen.getByText('t:loadProblems.appNoCopy')).toBeTruthy();
  });

  it('shows a problem once even when a refetch lists it again', async () => {
    getLoadProblems.mockResolvedValue({ error: false, msg: 'Ok', problems: [sectionsProblem] });
    const { emit } = renderWithMultiplex();
    await screen.findByText('t:loadProblems.title');

    emit();
    await waitFor(() => expect(getLoadProblems).toHaveBeenCalledTimes(2));

    expect(screen.getAllByText('t:loadProblems.title')).toHaveLength(1);
    expect(dismissLoadProblem).toHaveBeenCalledTimes(1);
  });

  it('does not announce, or dismiss, a problem before the locale has loaded', async () => {
    state.translated = false;
    getLoadProblems.mockResolvedValue({ error: false, msg: 'Ok', problems: [sectionsProblem] });
    renderWithMultiplex();

    await act(async () => { await Promise.resolve(); });
    expect(getLoadProblems).not.toHaveBeenCalled();
    expect(dismissLoadProblem).not.toHaveBeenCalled();
  });

  it('shows nothing when the service lists nothing or does not answer', async () => {
    getLoadProblems.mockResolvedValue(null);
    renderWithMultiplex();

    await waitFor(() => expect(getLoadProblems).toHaveBeenCalled());
    expect(screen.queryByText('t:loadProblems.title')).toBeNull();
  });
});
