import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DECLINE_COOLDOWN_MS, QUESTION_TTL_MS, _resetAppConfirmForTests, answerConfirm, askUser, currentConfirm, dropConfirmsFor, needsConfirmation, subscribeConfirm } from '../appConfirm';
import actions from '../../../sdk/docs/guide/dispatch-actions.json';

const question = (appId = 'a.b', action = 'system.power', args: Record<string, unknown> = { action: 'lock' }) => ({ appId, appName: 'App', action, args });

describe('appConfirm', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { _resetAppConfirmForTests(); vi.useRealTimers(); });

  it('lists exactly the actions the dispatch reference marks as needing a confirmation', () => {
    const flagged = (actions as { name: string; confirm?: boolean }[]).filter((a) => a.confirm).map((a) => a.name).sort();
    const known = ['system.power', 'system.launchShortcut', 'system.launch', 'system.sendKeys', 'system.sendText'].sort();
    expect(flagged).toEqual(known);
    for (const name of known) expect(needsConfirmation(name)).toBe(true);
    expect(needsConfirmation('system.shortcuts')).toBe(false);
    expect(needsConfirmation('notify.show')).toBe(false);
  });

  it('asks nobody when no dialog host is mounted', async () => {
    expect(await askUser(question())).toBe('noHost');
  });

  it('parks the call until the user answers, then resolves with the answer', async () => {
    subscribeConfirm(() => {});
    const answer = askUser(question());
    expect(currentConfirm()).toMatchObject({ appId: 'a.b', action: 'system.power', args: { action: 'lock' } });
    answerConfirm(true);
    expect(await answer).toBe('yes');
    expect(currentConfirm()).toBeUndefined();
  });

  it('shows the questions one at a time, in order, and one app has at most one open', async () => {
    subscribeConfirm(() => {});
    const first = askUser(question('a.b'));
    const second = askUser(question('c.d', 'system.sendKeys', { keys: 'Ctrl+C' }));
    expect(await askUser(question('a.b', 'system.power', { action: 'shutdown' }))).toBe('busy');
    expect(currentConfirm()?.appId).toBe('a.b');
    answerConfirm(true);
    expect(await first).toBe('yes');
    expect(currentConfirm()?.appId).toBe('c.d');
    answerConfirm(false);
    expect(await second).toBe('no');
  });

  it('does not ask an app again for a while after a no, then does', async () => {
    subscribeConfirm(() => {});
    const first = askUser(question());
    answerConfirm(false);
    expect(await first).toBe('no');

    expect(await askUser(question())).toBe('cooling');
    // Another app is unaffected.
    const other = askUser(question('c.d'));
    answerConfirm(true);
    expect(await other).toBe('yes');

    vi.advanceTimersByTime(DECLINE_COOLDOWN_MS);
    const again = askUser(question());
    answerConfirm(true);
    expect(await again).toBe('yes');
  });

  it('declines whatever is still waiting when the last dialog host goes away', async () => {
    const unsubscribe = subscribeConfirm(() => {});
    const waiting = askUser(question());
    unsubscribe();
    expect(await waiting).toBe('no');
    expect(currentConfirm()).toBeUndefined();
  });

  it('keeps the same question object until it is answered', () => {
    subscribeConfirm(() => {});
    void askUser(question());
    expect(currentConfirm()).toBe(currentConfirm());
  });

  it('withdraws a question nobody answered in time, without a cooldown, and shows the next one', async () => {
    const notified = vi.fn();
    subscribeConfirm(notified);
    const first = askUser(question('a.b'));
    const second = askUser(question('c.d'));

    vi.advanceTimersByTime(QUESTION_TTL_MS);

    expect(await first).toBe('expired');
    expect(await second).toBe('expired');
    expect(currentConfirm()).toBeUndefined();
    const again = askUser(question('a.b'));
    answerConfirm(true);
    expect(await again).toBe('yes');
  });

  it('does not expire a question that was answered', async () => {
    subscribeConfirm(() => {});
    const answered = askUser(question());
    answerConfirm(true);
    expect(await answered).toBe('yes');
    vi.advanceTimersByTime(QUESTION_TTL_MS);
    expect(currentConfirm()).toBeUndefined();
  });

  it('drops only the questions of the widget that left', async () => {
    subscribeConfirm(() => {});
    const gone = {};
    const stays = {};
    const dropped = askUser(question('a.b'), gone);
    const kept = askUser(question('c.d'), stays);

    dropConfirmsFor(gone);

    expect(await dropped).toBe('dropped');
    expect(currentConfirm()?.appId).toBe('c.d');
    answerConfirm(true);
    expect(await kept).toBe('yes');
  });

  it('answers yesAlways only for a question that offered it', async () => {
    subscribeConfirm(() => {});
    const offered = askUser({ ...question(), rememberable: true });
    answerConfirm(true, true);
    expect(await offered).toBe('yesAlways');

    const notOffered = askUser(question('c.d'));
    answerConfirm(true, true);
    expect(await notOffered).toBe('yes');
  });
});
