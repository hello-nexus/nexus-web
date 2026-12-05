// The host-side half of the confirmation the service demands before an app acts on the user's machine
// (power, launching, key presses). An app's call parks here until the user answers a dialog naming the app and
// the exact action; only a yes goes on to ask the service for the one-time token its dispatch needs.

/** Host actions the service refuses without a confirmation of the exact call. Kept equal to the `confirm` flags in dispatch-actions.json by a test. */
export const CONFIRM_ACTIONS: readonly string[] = [
  'system.power',
  'system.launchShortcut',
  'system.launch',
  'system.sendKeys',
  'system.sendText',
];

export function needsConfirmation(action: string): boolean {
  return CONFIRM_ACTIONS.includes(action);
}

export interface ConfirmQuestion {
  appId: string;
  /** The name the user knows the app by. */
  appName: string;
  action: string;
  args: Record<string, unknown>;
  /** The dialog offers "always allow"; the service said this app and this action can hold one. */
  rememberable?: boolean;
}

export type ConfirmOutcome = 'yes' | 'yesAlways' | 'no' | 'busy' | 'cooling' | 'noHost' | 'expired' | 'dropped';

export interface PendingConfirm extends ConfirmQuestion {
  settle: (outcome: ConfirmOutcome) => void;
}

/** After a no, the same app is not asked again for this long, so an app cannot nag the user into a yes. */
export const DECLINE_COOLDOWN_MS = 30_000;

/** A question left unanswered this long is withdrawn, the same lifetime the service gives the token it would mint. */
export const QUESTION_TTL_MS = 60_000;

interface Queued extends PendingConfirm { owner: object | undefined }

const queue: Queued[] = [];
const subscribers = new Set<() => void>();
const waiting = new Set<string>();
const declinedAt = new Map<string, number>();

function notify(): void {
  for (const fn of [...subscribers]) fn();
}

/**
 * Asks the user. Resolves with the user's answer, or with why nobody was asked: another dialog of this app is
 * already waiting, the user said no a moment ago, or no window is mounted to show one (a panel, a render page).
 * `owner` ties the question to the widget that asked, so `dropConfirmsFor` withdraws it when that widget leaves.
 */
export function askUser(question: ConfirmQuestion, owner?: object): Promise<ConfirmOutcome> {
  if (subscribers.size === 0) return Promise.resolve('noHost');
  if (waiting.has(question.appId)) return Promise.resolve('busy');
  const last = declinedAt.get(question.appId);
  if (last !== undefined && Date.now() - last < DECLINE_COOLDOWN_MS) return Promise.resolve('cooling');
  waiting.add(question.appId);
  return new Promise<ConfirmOutcome>((resolve) => {
    const entry: Queued = {
      ...question,
      owner,
      settle: (outcome) => {
        clearTimeout(timer);
        waiting.delete(question.appId);
        if (outcome === 'no') declinedAt.set(question.appId, Date.now());
        resolve(outcome);
      },
    };
    const timer = setTimeout(() => withdraw(entry, 'expired'), QUESTION_TTL_MS);
    queue.push(entry);
    notify();
  });
}

function withdraw(entry: Queued, outcome: ConfirmOutcome): void {
  const at = queue.indexOf(entry);
  if (at < 0) return;
  queue.splice(at, 1);
  entry.settle(outcome);
  notify();
}

/** Withdraws every question the widget behind `owner` asked and nobody answered; its pending call resolves as dropped. */
export function dropConfirmsFor(owner: object): void {
  for (const entry of queue.filter((q) => q.owner === owner)) withdraw(entry, 'dropped');
}

/** The dialog host subscribes while it is mounted. When the last one leaves, whatever is still waiting is declined. */
export function subscribeConfirm(fn: () => void): () => void {
  subscribers.add(fn);
  return () => {
    subscribers.delete(fn);
    if (subscribers.size === 0) {
      for (const pending of queue.splice(0)) pending.settle('no');
    }
  };
}

/** The question the dialog shows now; the same object until it is answered. */
export function currentConfirm(): PendingConfirm | undefined {
  return queue[0];
}

export function answerConfirm(yes: boolean, always = false): void {
  const pending = queue.shift();
  if (!pending) return;
  pending.settle(yes ? (always && pending.rememberable ? 'yesAlways' : 'yes') : 'no');
  notify();
}

/** Test seam: forget every queued question and cooldown. */
export function _resetAppConfirmForTests(): void {
  queue.splice(0).forEach((p) => p.settle('no'));
  waiting.clear();
  declinedAt.clear();
  subscribers.clear();
}
