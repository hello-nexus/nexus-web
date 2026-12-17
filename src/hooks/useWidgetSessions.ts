import { useCallback, useRef, useState } from 'react';
import { fetchWingmanSession, type WingmanExchange, type WingmanStreamPage } from '../api/wingman';
import { appendExchange } from '../components/views/WingmanPage/wingmanUtils';

/** One widget's conversation as the page holds it. */
export interface WidgetSession {
  exchanges: WingmanExchange[];
  hasMore: boolean;
  loading: boolean;
  failed: boolean;
  /** The service's stored conversation has been read in; an answer appended before that sits in a partial list. */
  loaded: boolean;
}

const EMPTY: WidgetSession = { exchanges: [], hasMore: false, loading: false, failed: false, loaded: false };

const time = (e: WingmanExchange) => Date.parse(e.ts) || 0;

/** Union by id, in time order, so a page read after newer exchanges were appended never lands behind them. */
function mergeByTime(a: readonly WingmanExchange[], b: readonly WingmanExchange[]): WingmanExchange[] {
  const seen = new Set(a.map(e => e.id));
  return [...a, ...b.filter(e => !seen.has(e.id))].sort((x, y) => time(x) - time(y));
}

/** The prefix the service reads as "a widget that is not made yet". */
export const DRAFT_SESSION_PREFIX = 'draft-';

/** A fresh key for a new-widget conversation. Plain characters only: the service refuses anything else. */
export function newDraftSessionKey(): string {
  const random = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
  return DRAFT_SESSION_PREFIX + random.replace(/[^A-Za-z0-9]/g, '').slice(0, 32);
}

/**
 * The per-widget conversations, keyed by widget id (or a draft key before the widget exists). Each key holds only
 * its own exchanges, so what one widget's chat shows, and what an answer is appended to, never mixes with another's.
 */
export function useWidgetSessions() {
  const [sessions, setSessions] = useState<Record<string, WidgetSession>>({});
  // Bumped when a key is dropped or moved, so a page fetch that resolves afterwards is discarded.
  const generation = useRef<Record<string, number>>({});
  const gen = (key: string) => generation.current[key] ?? 0;

  const patch = useCallback((key: string, change: (cur: WidgetSession) => WidgetSession) => {
    setSessions((all) => ({ ...all, [key]: change(all[key] ?? EMPTY) }));
  }, []);

  const get = useCallback((key: string | null): WidgetSession => (key ? sessions[key] ?? EMPTY : EMPTY), [sessions]);

  /** Reads the newest page of a session and merges it in. Resolves to the page, or null on a failure or a dropped key. */
  const refresh = useCallback(async (key: string): Promise<WingmanStreamPage | null> => {
    const started = gen(key);
    patch(key, (cur) => ({ ...cur, loading: cur.exchanges.length === 0 }));
    const page = await fetchWingmanSession(key).catch(() => null);
    if (started !== gen(key)) return null;
    patch(key, (cur) => page
      ? {
        exchanges: mergeByTime(cur.exchanges, page.exchanges),
        hasMore: cur.loaded ? cur.hasMore : page.hasMore,
        loading: false,
        failed: false,
        loaded: true,
      }
      : { ...cur, loading: false, failed: true });
    return page;
  }, [patch]);

  const loadOlder = useCallback(async (key: string) => {
    const cur = sessions[key];
    const oldest = cur?.exchanges[0];
    if (!cur || !oldest || !cur.hasMore || cur.loading) return;
    const started = gen(key);
    patch(key, (c) => ({ ...c, loading: true }));
    const page = await fetchWingmanSession(key, oldest.id).catch(() => null);
    if (started !== gen(key)) return;
    patch(key, (c) => {
      if (!page) return { ...c, loading: false, failed: true };
      // A page that adds nothing ends the paging, so a stream that cannot be walked further never loops.
      const added = page.exchanges.some(e => !c.exchanges.some(x => x.id === e.id));
      return { ...c, exchanges: mergeByTime(c.exchanges, page.exchanges), hasMore: added && page.hasMore, loading: false, failed: false };
    });
  }, [sessions, patch]);

  const append = useCallback((key: string, exchange: WingmanExchange) => {
    patch(key, (cur) => ({ ...cur, exchanges: appendExchange(cur.exchanges, exchange) }));
  }, [patch]);

  /** A draft that created a widget becomes that widget's session. */
  const rekey = useCallback((from: string, to: string) => {
    generation.current[from] = gen(from) + 1;
    setSessions((all) => {
      const { [from]: moved, ...rest } = all;
      if (!moved) return all;
      const target = rest[to] ?? EMPTY;
      return { ...rest, [to]: { ...target, exchanges: mergeByTime(target.exchanges, moved.exchanges) } };
    });
  }, []);

  /** Removes one session key immediately (for an owner deleted mid-turn) and invalidates any in-flight fetch for it. */
  const drop = useCallback((key: string) => {
    generation.current[key] = gen(key) + 1;
    setSessions((all) => {
      if (!(key in all)) return all;
      const rest = { ...all };
      delete rest[key];
      return rest;
    });
  }, []);

  /** Forgets every session whose owner is gone, so one made later under the same key starts empty. Drafts stay. */
  const prune = useCallback((keepKeys: ReadonlySet<string>, isDraft: (key: string) => boolean = (k) => k.startsWith(DRAFT_SESSION_PREFIX)) => {
    setSessions((all) => {
      const gone = Object.keys(all).filter((key) => !isDraft(key) && !keepKeys.has(key));
      if (gone.length === 0) return all;
      const rest = { ...all };
      for (const key of gone) {
        generation.current[key] = gen(key) + 1;
        delete rest[key];
      }
      return rest;
    });
  }, []);

  return { get, refresh, loadOlder, append, rekey, drop, prune };
}
