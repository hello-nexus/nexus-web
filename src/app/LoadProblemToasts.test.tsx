import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LoadProblem } from '../api/loadProblems';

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
      let text = key;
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
  });

  it('names the file, the reset sections and where the original is kept, then dismisses the problem', async () => {
    getLoadProblems.mockResolvedValue({ error: false, msg: 'Ok', problems: [sectionsProblem] });
    renderWithMultiplex();

    expect(await screen.findByText('loadProblems.title')).toBeTruthy();
    expect(screen.getByText(
      'loadProblems.sections file=settings.json sections=theme, lighting path=/data/settings.json.corrupt-20261205-101010',
    )).toBeTruthy();
    await waitFor(() => expect(dismissLoadProblem).toHaveBeenCalledWith('a1'));
  });

  it('uses the whole-file wording when no section was kept apart, and says so when no copy exists', async () => {
    getLoadProblems.mockResolvedValue({
      error: false, msg: 'Ok', problems: [{ id: 'b2', file: 'profiles.json', sections: [], keptPath: null, at: 2 }],
    });
    renderWithMultiplex();

    expect(await screen.findByText('loadProblems.file file=profiles.json path=loadProblems.noCopy')).toBeTruthy();
  });

  it('shows a problem once even when a refetch lists it again', async () => {
    getLoadProblems.mockResolvedValue({ error: false, msg: 'Ok', problems: [sectionsProblem] });
    const { emit } = renderWithMultiplex();
    await screen.findByText('loadProblems.title');

    emit();
    await waitFor(() => expect(getLoadProblems).toHaveBeenCalledTimes(2));

    expect(screen.getAllByText('loadProblems.title')).toHaveLength(1);
    expect(dismissLoadProblem).toHaveBeenCalledTimes(1);
  });

  it('shows nothing when the service lists nothing or does not answer', async () => {
    getLoadProblems.mockResolvedValue(null);
    renderWithMultiplex();

    await waitFor(() => expect(getLoadProblems).toHaveBeenCalled());
    expect(screen.queryByText('loadProblems.title')).toBeNull();
  });
});
