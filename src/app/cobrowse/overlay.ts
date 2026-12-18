// The rep's pointer dot and ping rings, drawn only on the customer's screen. They live
// in a closed shadow root, which the recorder cannot see, so they never reach the stream.

const STYLE = `
:host { all: initial; }
.cursor { position: fixed; left: 0; top: 0; width: 14px; height: 14px; margin: -7px 0 0 -7px;
  border-radius: 50%; background: var(--accent, #ff3b6b); border: 2px solid #fff;
  box-shadow: 0 0 6px rgba(0, 0, 0, 0.5); pointer-events: none; z-index: 2147483647;
  display: none; transition: transform 60ms linear; }
.ping { position: fixed; z-index: 2147483647; width: 0; height: 0; pointer-events: none; }
.ring, .dot { position: absolute; left: 0; top: 0; border-radius: 50%; transform: translate(-50%, -50%); }
.ring { width: 72px; height: 72px; border: 3px solid var(--accent, #ff3b6b);
  box-shadow: 0 0 12px var(--accent, #ff3b6b); opacity: 0; animation: radar 1.2s ease-out both; }
.dot { width: 12px; height: 12px; background: var(--accent, #ff3b6b); animation: dotFade 2.6s ease-out both; }
@keyframes radar { 0% { transform: translate(-50%, -50%) scale(0.15); opacity: 0.95; } 100% { transform: translate(-50%, -50%) scale(1); opacity: 0; } }
@keyframes dotFade { 0%, 70% { opacity: 1; } 100% { opacity: 0; } }
@media (prefers-reduced-motion: reduce) {
  .ring { animation-name: fadeOnly; animation-duration: 2.4s; }
  .ring:not(:first-child) { display: none; }
}
@keyframes fadeOnly { 0% { transform: translate(-50%, -50%) scale(0.6); opacity: 0.95; } 100% { transform: translate(-50%, -50%) scale(0.6); opacity: 0; } }
`;

export interface RepOverlay {
  moveCursor(x: number, y: number): void;
  ping(x: number, y: number): void;
  destroy(): void;
}

const PING_LIFETIME_MS = 4000;

export function createRepOverlay(): RepOverlay {
  const host = document.createElement('div');
  const root = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = STYLE;
  const cursor = document.createElement('div');
  cursor.className = 'cursor';
  cursor.setAttribute('aria-hidden', 'true');
  root.append(style, cursor);
  document.body.appendChild(host);

  return {
    moveCursor(x, y) {
      cursor.style.display = 'block';
      cursor.style.transform = `translate(${x}px, ${y}px)`;
    },
    ping(x, y) {
      const ping = document.createElement('div');
      ping.className = 'ping';
      ping.style.left = `${x}px`;
      ping.style.top = `${y}px`;
      for (let i = 0; i < 3; i++) {
        const ring = document.createElement('span');
        ring.className = 'ring';
        ring.style.animationDelay = `${i * 0.45}s`;
        ping.appendChild(ring);
      }
      const dot = document.createElement('span');
      dot.className = 'dot';
      ping.appendChild(dot);
      root.appendChild(ping);
      dot.addEventListener('animationend', () => ping.remove(), { once: true });
      window.setTimeout(() => ping.remove(), PING_LIFETIME_MS);
    },
    destroy() {
      host.remove();
    },
  };
}
