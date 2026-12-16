import styles from './assistPing.module.scss';

// Target format: `<data-testid>|<index among that testid>|<child-index path>`.
// An empty testid anchors the path at #root. Locale-independent on purpose:
// the rep and the customer can run Nexus in different languages.
export function describePingTarget(el: Element): string {
  const path: number[] = [];
  let node: Element | null = el;
  const root = document.getElementById('root');
  while (node && node !== root && !node.getAttribute('data-testid')) {
    const parent: Element | null = node.parentElement;
    if (!parent) break;
    path.unshift(Array.prototype.indexOf.call(parent.children, node));
    node = parent;
  }
  const testid = node?.getAttribute('data-testid') ?? '';
  const index = testid
    ? Array.prototype.indexOf.call(document.querySelectorAll(`[data-testid="${CSS.escape(testid)}"]`), node)
    : 0;
  return `${testid}|${Math.max(0, index)}|${path.join('.')}`;
}

/** Resolves a target string; a missing step stops at the deepest element found. */
export function resolvePingTarget(target: string): { el: Element; exact: boolean } | null {
  const [testid = '', indexRaw = '0', pathRaw = ''] = target.split('|');
  let node: Element | null = testid
    ? document.querySelectorAll(`[data-testid="${CSS.escape(testid)}"]`)[Number(indexRaw) || 0] ?? null
    : document.getElementById('root');
  if (!node) return null;
  for (const step of pathRaw ? pathRaw.split('.') : []) {
    const child: Element | undefined = node.children[Number(step)];
    if (!child) return { el: node, exact: false };
    node = child;
  }
  return { el: node, exact: true };
}

export function playPingAt(clientX: number, clientY: number): void {
  const host = document.createElement('div');
  host.className = styles.ping;
  host.style.left = `${clientX}px`;
  host.style.top = `${clientY}px`;
  for (let i = 0; i < 3; i++) {
    const ring = document.createElement('span');
    ring.className = styles.ring;
    ring.style.animationDelay = `${i * 0.45}s`;
    host.appendChild(ring);
  }
  host.appendChild(Object.assign(document.createElement('span'), { className: styles.dot }));
  document.body.appendChild(host);
  host.lastElementChild?.addEventListener('animationend', () => host.remove(), { once: true });
  window.setTimeout(() => host.remove(), 4000);
}

export function playPingOn(el: Element, x: number, y: number): void {
  el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  const r = el.getBoundingClientRect();
  playPingAt(r.left + r.width * x, r.top + r.height * y);
}
