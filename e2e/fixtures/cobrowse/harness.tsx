// Mounts the rep's live view against an in-page fake session so a spec can feed it
// recorded events and read back what the rep sent.
import { createRoot } from 'react-dom/client';
import '../../../src/styles/variables.scss';
import '../../../src/styles/global.scss';
import { I18nProvider } from '../../../src/lib/i18n';
import enTranslations from '../../../src/locales/en.json';
import { CobrowseViewer } from '../../../src/assist/viewer/CobrowseViewer';
import { CbReceiver, CbSender, type CbMessage } from '../../../src/assist/shared/cobrowseCodec';
import type { CobrowseTransport } from '../../../src/assist/shared/cobrowseTransport';

const listeners = new Set<(b: Uint8Array<ArrayBuffer>) => void>();
const resumeListeners = new Set<() => void>();
const receiver = new CbReceiver();
const sender = new CbSender();
const sent: CbMessage[] = [];
let ended = 0;
const startedAt = performance.now();

const transport: CobrowseTransport = {
  sessionId: 'harness',
  brandId: 'brand',
  brandName: 'Harness Brand',
  sendFrame: async (bytes) => {
    const msg = receiver.push(bytes);
    if (msg) sent.push(msg);
  },
  onFrame: (l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  onResume: (l) => {
    resumeListeners.add(l);
    return () => resumeListeners.delete(l);
  },
  onSuspend: () => () => {},
  endSession: async () => {
    ended += 1;
  },
  clock: () => ({ elapsedSeconds: Math.floor((performance.now() - startedAt) / 1000), remainingSeconds: 3600 - Math.floor((performance.now() - startedAt) / 1000) }),
};

declare global {
  interface Window {
    __cb: {
      deliver(msg: CbMessage): void;
      sent: CbMessage[];
      resume(): void;
      ended(): number;
    };
  }
}

window.__cb = {
  deliver: (msg) => {
    for (const frame of sender.encode(msg)) for (const l of listeners) l(new Uint8Array(frame));
  },
  sent,
  resume: () => resumeListeners.forEach((l) => l()),
  ended: () => ended,
};

createRoot(document.getElementById('root')!).render(
  <I18nProvider initialLanguage="en" initialTranslations={enTranslations}>
    <CobrowseViewer transport={transport} onEnd={() => void transport.endSession()} />
  </I18nProvider>,
);
