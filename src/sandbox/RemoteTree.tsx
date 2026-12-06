// Owned React-19 renderer over a @remote-dom RemoteReceiver. (We don't use
// @remote-dom/react/host - it peers React 17/18; the app is React 19.) Each
// remote node gets its own subscription, because the receiver only notifies a
// node's direct property/children changes, not nested ones.

import { useCallback, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { NODE_TYPE_ELEMENT, NODE_TYPE_TEXT } from '@remote-dom/core';
import type {
  RemoteReceiver,
  RemoteReceiverElement,
  RemoteReceiverNode,
  RemoteReceiverParent,
  RemoteReceiverText,
} from '@remote-dom/core/receivers';
import { ELEMENT_COMPONENTS } from './elementMap';

/**
 * The events only a person's own interaction raises (a press, a slider or stepper change, a pick), as opposed to
 * passive reports from the host (progress, complete, error, focus, blur). `onGesture` hears each one just before the
 * worker does, with the event name: a detached preview lets a dispatch through for a moment after any of them, while
 * only a press opens an immersive view or claims the solo clock.
 */
const GESTURE_EVENTS = new Set([
  'press', 'longpress', 'input', 'change', 'submit', 'toggle', 'select', 'pick', 'confirm', 'primary',
  'remove', 'delete', 'action', 'dismiss', 'pointclick', 'rangeselect', 'monthchange', 'preview',
]);

type Listeners = RemoteReceiverElement['eventListeners'];

function withGesture(listeners: Listeners, onGesture: (event: string) => void): Listeners {
  return new Proxy(listeners, {
    get(target, key) {
      const f: unknown = Reflect.get(target, key);
      if (typeof key !== 'string' || !GESTURE_EVENTS.has(key) || typeof f !== 'function') return f;
      return (...args: unknown[]) => {
        onGesture(key);
        return (f as (...a: unknown[]) => unknown)(...args);
      };
    },
  });
}

export function RemoteTree({ receiver, onGesture }: { receiver: RemoteReceiver; onGesture?: (event: string) => void }) {
  return <RemoteChildren receiver={receiver} parent={receiver.root} onGesture={onGesture} />;
}

function useReceiverNode<T extends RemoteReceiverParent | RemoteReceiverNode>(
  receiver: RemoteReceiver,
  node: T,
): T {
  // The receiver mutates each node snapshot in place and bumps `version`, so the
  // node reference is stable. We must drive useSyncExternalStore off `version`
  // (a primitive that changes), then read the live node during render - otherwise
  // Object.is sees the same reference and skips the re-render.
  // Stable per [receiver, node]: an inline closure makes React resubscribe on every render.
  const subscribe = useCallback(
    (onChange: () => void) => {
      const controller = new AbortController();
      receiver.subscribe(node, () => onChange(), { signal: controller.signal });
      return () => controller.abort();
    },
    [receiver, node],
  );
  const getSnapshot = useCallback(() => receiver.get(node)?.version ?? -1, [receiver, node]);
  useSyncExternalStore(subscribe, getSnapshot);
  return (receiver.get(node) as T | undefined) ?? node;
}

function RemoteChildren({ receiver, parent, onGesture }: { receiver: RemoteReceiver; parent: RemoteReceiverParent; onGesture?: (event: string) => void }) {
  const current = useReceiverNode(receiver, parent);
  return (
    <>
      {current.children.map((child) => (
        <RemoteChild key={child.id} receiver={receiver} node={child} onGesture={onGesture} />
      ))}
    </>
  );
}

function RemoteChild({ receiver, node, onGesture }: { receiver: RemoteReceiver; node: RemoteReceiverNode; onGesture?: (event: string) => void }): ReactNode {
  const current = useReceiverNode(receiver, node);

  if (current.type === NODE_TYPE_TEXT) {
    return <>{(current as RemoteReceiverText).data}</>;
  }
  if (current.type !== NODE_TYPE_ELEMENT) return null;

  const el = current as RemoteReceiverElement;
  const Component = ELEMENT_COMPONENTS[el.element as keyof typeof ELEMENT_COMPONENTS];
  if (!Component) return null; // unknown element -> nothing reaches the DOM

  const children = el.children.length
    ? el.children.map((child) => <RemoteChild key={child.id} receiver={receiver} node={child} onGesture={onGesture} />)
    : null;

  return (
    <Component {...el.properties} __events={onGesture ? withGesture(el.eventListeners, onGesture) : el.eventListeners}>
      {children}
    </Component>
  );
}
