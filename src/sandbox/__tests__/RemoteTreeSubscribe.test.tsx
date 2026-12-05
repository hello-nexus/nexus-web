// Proves the per-node receiver subscription is stable across re-renders, so a busy
// SDK app does not tear down and re-add every subscription on each render.

import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, act } from '@testing-library/react';
import { RemoteReceiver } from '@remote-dom/core/receivers';
import {
  ROOT_ID, NODE_TYPE_ELEMENT, MUTATION_TYPE_INSERT_CHILD, MUTATION_TYPE_UPDATE_PROPERTY,
} from '@remote-dom/core';
import { RemoteTree } from '../RemoteTree';

function text(id: string, value: string) {
  return { id, type: NODE_TYPE_ELEMENT, element: 'ui-text', properties: { value }, attributes: {}, eventListeners: {}, children: [] };
}

function seed(receiver: RemoteReceiver, ids: string[]) {
  act(() => {
    receiver.connection.mutate(
      ids.map((id, i) => [MUTATION_TYPE_INSERT_CHILD, ROOT_ID, text(id, `v-${id}`), i]) as never,
    );
  });
}

// Tracks live (not yet aborted) subscriptions and the total ever created.
function track(receiver: RemoteReceiver) {
  const orig = receiver.subscribe.bind(receiver);
  const stats = { added: 0, aborted: 0 };
  vi.spyOn(receiver, 'subscribe').mockImplementation(((node: never, cb: never, opts?: { signal?: AbortSignal }) => {
    stats.added += 1;
    opts?.signal?.addEventListener('abort', () => { stats.aborted += 1; });
    return orig(node, cb, opts);
  }) as never);
  return stats;
}

afterEach(() => cleanup());

describe('RemoteTree receiver subscriptions', () => {
  it('does not resubscribe when re-rendered with the same receiver and nodes', () => {
    const receiver = new RemoteReceiver();
    seed(receiver, ['a', 'b', 'c']);
    const stats = track(receiver);
    const { rerender } = render(<RemoteTree receiver={receiver} />);
    const added = stats.added;
    expect(added).toBeGreaterThan(0);

    for (let i = 0; i < 3; i++) rerender(<RemoteTree receiver={receiver} onGesture={() => {}} />);

    expect(stats.added).toBe(added);
    expect(stats.aborted).toBe(0);
  });

  it('still delivers updates after re-renders, without resubscribing', () => {
    const receiver = new RemoteReceiver();
    seed(receiver, ['a']);
    const stats = track(receiver);
    const { rerender } = render(<RemoteTree receiver={receiver} />);
    rerender(<RemoteTree receiver={receiver} onGesture={() => {}} />);
    const added = stats.added;

    act(() => {
      receiver.connection.mutate([[MUTATION_TYPE_UPDATE_PROPERTY, 'a', 'value', 'changed']] as never);
    });

    expect(screen.getByText('changed')).toBeTruthy();
    expect(stats.added).toBe(added);
    expect(stats.aborted).toBe(0);
  });

  it('resubscribes when the receiver changes and unsubscribes the old one', () => {
    const first = new RemoteReceiver();
    const second = new RemoteReceiver();
    seed(first, ['a']);
    seed(second, ['a']);
    const s1 = track(first);
    const s2 = track(second);
    const { rerender } = render(<RemoteTree receiver={first} />);
    expect(s1.added).toBeGreaterThan(0);

    rerender(<RemoteTree receiver={second} />);

    expect(s1.aborted).toBe(s1.added);
    expect(s2.added).toBeGreaterThan(0);
    expect(s2.aborted).toBe(0);
  });

  it('subscribes only the newly added node', () => {
    const receiver = new RemoteReceiver();
    seed(receiver, ['a']);
    const stats = track(receiver);
    render(<RemoteTree receiver={receiver} />);
    const added = stats.added;

    act(() => {
      receiver.connection.mutate([[MUTATION_TYPE_INSERT_CHILD, ROOT_ID, text('n', 'new'), 1]] as never);
    });
    expect(screen.getByText('new')).toBeTruthy();
    // New child subscribes; the root re-renders without resubscribing.
    expect(stats.added).toBe(added + 1);
    expect(stats.aborted).toBe(0);
  });
});
