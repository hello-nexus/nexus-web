import { act, render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/devTools', () => ({ DEV_TOOLS: true }));

import { MultiplexContext, type MultiplexContextValue } from '../hooks/useMultiplexSocket';
import { WINGMAN_WIDGETS_TOPIC } from '../api/wingmanWidgets';
import { pendingPlacements, resetPlacementQueueForTests } from '../panel/engine/wingmanPlacementQueue';
import { WingmanPlacementQueue } from './WingmanPlacementQueue';

function mount() {
  const listeners = new Set<(data: unknown) => void>();
  const ctx = {
    subscribe: (topic: string, fn: (data: unknown) => void) => { if (topic === WINGMAN_WIDGETS_TOPIC) listeners.add(fn); },
    unsubscribe: (_t: string, fn: (data: unknown) => void) => { listeners.delete(fn); },
    connected: true,
    transport: 'lan',
  } as unknown as MultiplexContextValue;
  render(<MultiplexContext.Provider value={ctx}><WingmanPlacementQueue /></MultiplexContext.Provider>);
  return (frame: unknown) => act(() => { listeners.forEach(fn => fn(frame)); });
}

beforeEach(() => { resetPlacementQueueForTests(); });

describe('WingmanPlacementQueue', () => {
  it('queues a place frame once however many times it arrives', () => {
    const emit = mount();
    emit({ kind: 'place', appId: 'local.wingman.cpu', requestId: 'r1', size: '2x2' });
    emit({ kind: 'place', appId: 'local.wingman.cpu', requestId: 'r1', size: '2x2' });
    expect(pendingPlacements()).toMatchObject([{ requestId: 'r1', appId: 'local.wingman.cpu', size: '2x2' }]);
  });

  it('ignores frames that are not complete placement requests', () => {
    const emit = mount();
    emit({ kind: 'created', appId: 'local.wingman.cpu' });
    emit({ kind: 'place', appId: 'local.wingman.cpu' });
    emit(null);
    expect(pendingPlacements()).toEqual([]);
  });
});
