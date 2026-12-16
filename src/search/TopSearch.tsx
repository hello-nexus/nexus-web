import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { ArrowUpRight, Calculator, ChevronRight, Search, Zap } from 'lucide-react';
import classNames from 'classnames';
import { useTranslation } from '../lib/i18n';
import { useUiSettings } from '../hooks/useUiSettings';
import { useUnifiedDevices } from '../hooks/useUnifiedDevices';
import { useProfiles } from '../hooks/useProfiles';
import { usePanelToggles } from './usePanelToggles';
import { useSearchLiveState } from './useSearchLiveState';
import { useClickOutside } from '../hooks/useClickOutside';
import { useCommandPalette } from './CommandPaletteContext';
import { useToastSafe } from '../components/common/Toast/Toast';
import { subscribeMarketplaceRegistry } from '../widgets/marketplaceRegistry';
import type { CommandContext, PaletteDevice, SearchEntry } from './types';
import { buildEntries } from './providers';
import { buildParamEntries } from './paramActions';
import { scoreEntry } from './match';
import { frecencyBoost, recordUse, snapshotFrecency, type FrecencyMap } from './frecency';
import { tryCalc } from './calc';
import { useSearchLocalSetup, useSearchWingmanAsk, useSearchWingmanStatus } from './wingmanSearchHooks';
import { WingmanMarkdown } from '../components/views/WingmanPage/WingmanMarkdown';
import { useOnboardingHint } from '../hooks/useOnboardingHint';
import { WingmanBanner, WingmanProgressCard, WINGMAN_BANNER_HINT_ID, shouldShowWingmanBanner } from './WingmanBanner';
import { WingmanIcon } from '../components/icons/WingmanIcon';
import { WingmanActions } from '../components/views/WingmanPage/WingmanActions';
import { WingmanOptions } from '../components/views/WingmanPage/WingmanOptions';
import { useElapsedSeconds } from '../hooks/useElapsedSeconds';
import { cancelWingmanAsk, fetchWingmanStream } from '../api/wingman';
import { WingmanModelNotice } from '../components/views/WingmanPage/WingmanModelNotice';
import { LOCAL_PROVIDER_IDS } from '../components/views/WingmanPage/premiumProvider';
import { modelNoticeKind, MAX_ASK_CHARS } from '../components/views/WingmanPage/wingmanUtils';
import { WINGMAN_BUILD } from '../lib/wingmanBuild';
import { emitRadialBloomFromElement } from '../lib/backgroundEffects';
import { HelloGreeting } from './HelloGreeting';
import { dismissHelloGreeting, useHelloGreetingPending } from './helloGreetingStore';
import { Button } from '../components/common/Button/Button';
import styles from './TopSearch.module.scss';

/** Ask outcomes that sit on screen until the user edits the field or reopens search. */
const isResettable = (state: string) => state === 'error' || state === 'busy' || state === 'tooLong';

const MAX_RESULTS = 40;
// Beat after an action fires so the row flash / switch flip is seen before close.
const CLOSE_DELAY = 280;
const MAX_SUGGESTIONS = 8;
const MAX_RECENTS = 5;
const ASK_ENTRY_ID = 'ai:ask';

/**
 * The top-bar search pill. Resting, it shows the page name and opens on click
 * or `/`. Active, it turns into an input with a results box docked directly
 * beneath it - no full-screen scrim, the app stays visible behind. Esc or a
 * click outside restores the page title.
 */
export function TopSearch({ pageTitle, online, platform }: { pageTitle: string; online: boolean; platform: string }) {
  const { isOpen, open, close, host } = useCommandPalette();
  const { t } = useTranslation();
  const { settings, update } = useUiSettings();
  const { unified } = useUnifiedDevices(isOpen);
  const { profiles, activeId, switchProfile, libraryDecisionAccountId } = useProfiles(isOpen);
  const { push } = useToastSafe();
  const panel = usePanelToggles(isOpen);
  const live = useSearchLiveState(isOpen && online);
  // Wingman builds only; the public flavor gets an idle ask and no status.
  const wingman = useSearchWingmanAsk();
  const { adopt: adoptWingman, ask: askWingmanHook, reset: resetWingman } = wingman;
  const wingmanState = wingman.state;
  const wingmanStateRef = useRef(wingmanState);
  useEffect(() => { wingmanStateRef.current = wingmanState; });
  // The other surface's ask just finished: drop the busy notice it caused and
  // show the answer it produced.
  const adoptLatest = useCallback(() => {
    if (!WINGMAN_BUILD) return;
    if (wingmanState === 'busy') resetWingman();
    else if (wingmanState !== 'idle') return;
    void fetchWingmanStream(undefined, 1).then((page) => {
      const latest = page?.exchanges[page.exchanges.length - 1];
      if (latest) adoptWingman(latest);
    }).catch(() => {});
  }, [wingmanState, adoptWingman, resetWingman]);
  // Wingman ships in dev-tools builds and internal alphas.
  const wingmanBuild = WINGMAN_BUILD;
  const { status: wingmanStatus, pending: wingmanPending, refresh: refreshWingman } = useSearchWingmanStatus(wingmanBuild && isOpen && online, adoptLatest);
  // A refusal because Wingman is not ready is explained by the status, not an error of its own: re-read it and clear.
  useEffect(() => {
    if (wingmanState !== 'unavailable') return;
    void refreshWingman();
    resetWingman();
  }, [wingmanState, refreshWingman, resetWingman]);
  const [lastAnswerOpen, setLastAnswerOpen] = useState(false);
  const localSelected = WINGMAN_BUILD && wingmanStatus !== null && LOCAL_PROVIDER_IDS.includes(wingmanStatus.provider);
  const { setup: localSetup } = useSearchLocalSetup(wingmanBuild && isOpen && online && localSelected);
  // A local model that is not installed and ready (or still arriving) means no ask: say so instead of failing.
  const noticeKind = WINGMAN_BUILD ? modelNoticeKind(localSetup, wingmanStatus) : null;
  const modelPending = noticeKind !== null;
  const modelNotReady = modelPending || (localSetup !== null && !localSetup.modelReady);
  const wingmanUsable = wingmanBuild && online && wingmanStatus?.available === true && !modelNotReady;
  const bannerHint = useOnboardingHint(WINGMAN_BUILD ? WINGMAN_BANNER_HINT_ID : '', wingmanBuild && isOpen && online);
  const showWingmanBanner = WINGMAN_BUILD && shouldShowWingmanBanner({ devTools: wingmanBuild, online, available: wingmanStatus?.available, dismissed: bannerHint.dismissed });

  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const hasAnswer = wingman.state === 'success' && wingman.exchange !== null;
  const stopId = wingman.state === 'loading' ? wingman.askId : wingmanPending?.id ?? null;
  const asking = wingman.state === 'loading' || (wingmanPending !== null && wingman.state === 'idle');
  // One cancel per ask: a repeat could land on a later ask.
  const [stopping, setStopping] = useState(false);
  useEffect(() => {
    if (!asking) setStopping(false);
  }, [asking]);
  // An empty field with an answer (or a pending ask) on screen shows that instead of the suggestions.
  const hideResults = query.trim() === '' && (hasAnswer || asking);
  const pendingStartedMs = wingmanPending ? Date.parse(wingmanPending.startedAt) : NaN;
  const elapsed = useElapsedSeconds(wingman.state === 'loading' ? wingman.startedAt : Number.isNaN(pendingStartedMs) ? null : pendingStartedMs);
  // Optimistic toggle states (id → on/off), so a switch reflects clicks without
  // waiting for a refetch - and clicking the switch keeps search open.
  const [optimistic, setOptimistic] = useState<Record<string, boolean>>({});
  // The action row whose ⚡ is flashing just before close, for tactile feedback.
  const [triggered, setTriggered] = useState<string | null>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useClickOutside(dockRef, close, isOpen);

  // The boot greeting is dismissed by any disruption: opening the palette
  // (click, /, or typing, which all require isOpen) or a route/page change.
  const pendingGreeting = useHelloGreetingPending();
  useEffect(() => {
    if (isOpen) dismissHelloGreeting();
  }, [isOpen]);
  const lastPageTitleRef = useRef(pageTitle);
  useEffect(() => {
    if (lastPageTitleRef.current !== pageTitle) {
      lastPageTitleRef.current = pageTitle;
      dismissHelloGreeting();
    }
  }, [pageTitle]);

  // Rebuild entries when the marketplace registry refreshes (install/uninstall):
  // the installed-apps source reads a module-level cache React can't observe.
  const [marketTick, bumpMarket] = useReducer((n: number) => n + 1, 0);
  useEffect(() => subscribeMarketplaceRegistry(bumpMarket), []);

  // Snapshot frecency + clock when search opens (Date.now() in an effect, never
  // during render). Reset the query and focus the input.
  const [snap, setSnap] = useState<{ map: FrecencyMap; now: number }>({ map: {}, now: 0 });
  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setActive(0);
    if (isResettable(wingmanStateRef.current)) resetWingman();
    setOptimistic({});
    setTriggered(null);
    setSnap({ map: snapshotFrecency(), now: Date.now() });
    const id = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [isOpen, resetWingman]);

  const devices = useMemo<PaletteDevice[]>(
    () => unified
      .filter((d) => d.navigable)
      .map((d) => ({ key: d.key, name: d.shortName || d.name, subtitle: d.subtitle, iconSrc: d.iconSrc, connected: d.connected })),
    [unified],
  );

  const ctx = useMemo<CommandContext>(() => ({
    t, online, devices, settings, updateSettings: update, host, close, panel, platform, live,
    // Another account's profiles are never offered; the service sends none, and this keeps a list it did send earlier out too.
    profiles: libraryDecisionAccountId ? [] : profiles.map((p) => ({ id: p.id, name: p.name })),
    activeProfileId: libraryDecisionAccountId ? '' : activeId,
    switchProfile: (id) => { void switchProfile(id); },
    notify: (title) => push({ title }),
  }), [t, online, devices, settings, update, host, close, panel, platform, live, profiles, activeId, libraryDecisionAccountId, switchProfile, push]);

  // marketTick busts the memo when the marketplace registry refreshes (the
  // installed-apps source reads a module cache that isn't part of ctx).
  const entries = useMemo(() => { void marketTick; return buildEntries(ctx); }, [ctx, marketTick]);
  const calc = useMemo(() => tryCalc(query), [query]);

  const results = useMemo<SearchEntry[]>(() => {
    const q = query.trim();
    let list: SearchEntry[];
    if (!q) {
      const recents = entries
        .filter((e) => snap.map[e.id])
        .sort((a, b) => frecencyBoost(b.id, snap.map, snap.now) - frecencyBoost(a.id, snap.map, snap.now))
        .slice(0, MAX_RECENTS);
      const seen = new Set(recents.map((e) => e.id));
      const suggest = entries.filter((e) => e.suggest && !seen.has(e.id));
      list = [...recents, ...suggest].slice(0, MAX_SUGGESTIONS);
    } else {
      // Relevance first (the band already prioritizes title > keyword); then a
      // direct action above a navigation for the same match (search "tray" → the
      // toggle before "Settings › General"); then frecency as the final tiebreak.
      const kindRank = (e: SearchEntry) => (e.kind === 'action' ? 0 : 1);
      list = entries
        .map((e) => ({ e, s: scoreEntry(q, e) }))
        .filter((x): x is { e: SearchEntry; s: number } => x.s != null)
        .sort((a, b) =>
          b.s - a.s
          || kindRank(a.e) - kindRank(b.e)
          || frecencyBoost(b.e.id, snap.map, snap.now) - frecencyBoost(a.e.id, snap.map, snap.now))
        .slice(0, MAX_RESULTS)
        .map((x) => x.e);
    }
    // Query-synthesized entries: the calculator result and value-setting
    // actions ("brightness 60") lead the list when the query parses as one.
    const paramEntries = buildParamEntries(query, ctx);
    const synthesized: SearchEntry[] = [...paramEntries];
    if (calc) {
      synthesized.unshift({
        id: 'compute', title: calc.value, subtitle: `${calc.expr} =`, kind: 'action',
        icon: <Calculator size={18} />, hint: t('search.calc.copy'),
        run: () => { try { void navigator.clipboard?.writeText(calc.value); } catch { /* clipboard blocked */ } },
      });
    }
    // Any typed text can go to Wingman; a calculation or value-setting command
    // still leads the default highlight (see defaultActive), the ask row stays one ArrowUp away.
    if (wingmanUsable && q.length > 0) {
      synthesized.unshift({
        id: ASK_ENTRY_ID, kind: 'action',
        title: t('search.ai.ask.title'), subtitle: t('search.ai.ask.subtitle', { query: q }),
        icon: <WingmanIcon size={18} />,
        // Submitting is handled by runEntry special-casing ASK_ENTRY_ID - it
        // keeps the palette open and streams the answer, unlike a plain run().
        run: () => {},
      });
    }
    return synthesized.length > 0 ? [...synthesized, ...list] : list;
  }, [query, entries, snap, calc, t, ctx, wingmanUsable]);

  // Row Enter acts on with nothing manually chosen yet. A synthesized ASK
  // entry (when present) always sits at index 0, but any real match takes
  // the default so Enter keeps navigating/acting exactly as it did before
  // the assistant entry existed; ASK becomes the default when it is the sole
  // result, or while following up on an answer on screen (typed text then
  // continues that conversation instead of running a fuzzy match).
  const defaultActive = !hasAnswer && results.length > 1 && results[0]?.id === ASK_ENTRY_ID ? 1 : 0;

  useEffect(() => { setActive((i) => (i >= results.length ? defaultActive : i)); }, [results.length, defaultActive]);
  useEffect(() => { setActive(defaultActive); }, [query, defaultActive]);
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-idx="${active}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  // Current displayed state of a toggle (optimistic override wins until refetch).
  const toggleState = useCallback(
    (entry: SearchEntry) => optimistic[entry.id] ?? !!entry.toggle,
    [optimistic],
  );

  const applyToggle = useCallback((entry: SearchEntry) => {
    const next = !toggleState(entry);
    entry.setToggle?.(next);
    setOptimistic((m) => ({ ...m, [entry.id]: next }));
  }, [toggleState]);

  // The field empties as the ask is sent; an over-long or repeated ask keeps its text.
  const askWingmanText = useCallback(async (text: string) => {
    // While another surface has an ask running the service refuses with busy,
    // which the busy panel reports.
    const sending = WINGMAN_BUILD && wingmanStateRef.current !== 'loading' && text.length <= MAX_ASK_CHARS;
    const pending = askWingmanHook(text);
    if (sending) setQuery((q) => (q.trim() === text ? '' : q));
    await pending;
  }, [askWingmanHook]);

  // Select a result (row click outside the switch, or Enter). Actions flash the
  // row briefly so the change registers, then close; navigations close at once.
  const runEntry = useCallback((entry: SearchEntry) => {
    // The ask entry submits a query and streams the answer in place - it must
    // not flash/close like a normal action.
    if (entry.id === ASK_ENTRY_ID) {
      void askWingmanText(query.trim());
      return;
    }
    recordUse(entry.id);
    if (entry.kind === 'action') {
      // Selecting an action blooms; a navigation commits nothing, so it does not.
      if (pillRef.current) emitRadialBloomFromElement(pillRef.current);
      setTriggered(entry.id);
      if (entry.toggle !== undefined) applyToggle(entry);
      else entry.run();
      window.setTimeout(close, CLOSE_DELAY);
    } else {
      entry.run();
      close();
    }
  }, [close, applyToggle, askWingmanText, query]);

  // Mouse directly on the switch: flip in place, no flash, search stays open.
  const switchToggle = useCallback((entry: SearchEntry) => {
    recordUse(entry.id);
    applyToggle(entry);
  }, [applyToggle]);

  const onKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      return;
    }
    // With the answer on screen in place of the results there is nothing to move through or run.
    if (hideResults) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => (results.length ? (i + 1) % results.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => (results.length ? (i - 1 + results.length) % results.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const entry = results[active];
      if (entry) runEntry(entry);
    } else if (e.key === 'Home') {
      setActive(0);
    } else if (e.key === 'End') {
      setActive(Math.max(0, results.length - 1));
    }
  }, [results, active, runEntry, close, hideResults]);

  const openWingmanPage = useCallback(() => {
    host.goView('wingman', 'chat');
    close();
  }, [host, close]);

  const isSuggestions = query.trim() === '' && !calc;
  const sectionLabel = isSuggestions
    ? (results.some((e) => snap.map[e.id]) ? t('search.section.recent') : t('search.section.suggestions'))
    : null;

  return (
    <div className={styles.dock} ref={dockRef} data-no-window-drag data-topbar-search>
      {isOpen ? (
        <div className={classNames(styles.pill, styles.pillActive, wingmanUsable && styles.pillAi)} ref={pillRef}>
          <Search size={15} className={styles.glyph} aria-hidden />
          <input
            ref={inputRef}
            className={styles.input}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setLastAnswerOpen(false);
              if (isResettable(wingmanState)) resetWingman();
            }}
            onKeyDown={onKeyDown}
            placeholder={hasAnswer && query === '' ? t('search.ai.followUp') : t('search.placeholder')}
            aria-label={hasAnswer && query === '' ? t('search.ai.followUp') : t('search.placeholder')}
            autoComplete="off"
            spellCheck={false}
            role="combobox"
            aria-expanded={!hideResults}
            aria-controls={hideResults ? undefined : 'top-search-list'}
          />
          {/* eslint-disable-next-line i18next/no-literal-string -- keyboard keycap label */}
          <kbd className={styles.escHint}>esc</kbd>
        </div>
      ) : (
        <button
          type="button"
          className={classNames(styles.pill, styles.pillButton, wingmanUsable && styles.pillAi)}
          onClick={open}
          aria-label={t('search.placeholder')}
          aria-keyshortcuts="/ Meta+K Control+K"
        >
          <Search size={15} className={styles.glyph} aria-hidden />
          {pendingGreeting ? (
            <HelloGreeting key={pendingGreeting.id} textKey={pendingGreeting.textKey} />
          ) : (
            <h1 className={styles.title}>{pageTitle}</h1>
          )}
          <span className={styles.kbdHint} aria-hidden>
            <span className={styles.kbdHintLabel}>{t('search.pressHint')}</span>
            <kbd>/</kbd>
          </span>
        </button>
      )}

      {isOpen && (
        <div className={styles.dropdown} ref={listRef}>
          {!hideResults && (
            <div role="listbox" id="top-search-list">
              {sectionLabel && <div className={styles.sectionLabel}>{sectionLabel}</div>}
              {results.length === 0 ? (
                <div className={styles.empty}>{t('search.noresults', { query })}</div>
              ) : (
                results.map((entry, idx) => (
                  <button
                    key={entry.id}
                    type="button"
                    data-idx={idx}
                    role="option"
                    aria-selected={idx === active}
                    className={classNames(styles.row, {
                      [styles.rowActive]: idx === active,
                      [styles.rowFlash]: triggered === entry.id,
                    })}
                    onMouseMove={() => setActive(idx)}
                    onClick={(e) => {
                      // Clicking the switch itself flips it and keeps search open (no
                      // flash); anywhere else on the row selects (flash + close).
                      if (entry.toggle !== undefined && (e.target as HTMLElement).closest('[data-switch]')) {
                        switchToggle(entry);
                      } else {
                        runEntry(entry);
                      }
                    }}
                  >
                    <span className={styles.rowIcon}>{entry.icon}</span>
                    <span className={styles.rowText}>
                      <span className={styles.rowTitle}>{entry.title}</span>
                      {entry.subtitle && <span className={styles.rowSubtitle}>{entry.subtitle}</span>}
                    </span>
                    {entry.toggle !== undefined ? (
                      // The on/off control itself: a switch in the current state.
                      // Clicking it flips in place (search stays open).
                      <span
                        data-switch
                        role="switch"
                        aria-checked={toggleState(entry)}
                        className={classNames(styles.switch, { [styles.switchOn]: toggleState(entry) })}
                      >
                        <span className={styles.switchKnob} />
                      </span>
                    ) : (
                      <>
                        {entry.hint && <span className={styles.rowHint}>{entry.hint}</span>}
                        {/* Action vs navigation cue: ⚡ applies now, ↗ opens a page.
                            The focused row spells it out with a verb. */}
                        <span className={classNames(styles.rowKind, {
                          [styles.rowKindAction]: entry.kind === 'action',
                          [styles.rowKindShown]: idx === active,
                        })}>
                          {idx === active && (
                            <span className={styles.rowVerb}>
                              {entry.kind === 'action' ? t('search.kind.apply') : t('search.kind.open')}
                            </span>
                          )}
                          {entry.kind === 'action'
                            ? <Zap size={14} aria-hidden />
                            : <ArrowUpRight size={14} aria-hidden />}
                        </span>
                      </>
                    )}
                  </button>
                ))
              )}
            </div>
          )}
          {WINGMAN_BUILD && (
            <>
              {asking && (
                <WingmanProgressCard
                  question={(wingman.state === 'loading' ? wingman.question : wingmanPending?.question) ?? ''}
                  seconds={elapsed}
                  canStop={!stopping && !!stopId}
                  onOpen={openWingmanPage}
                  onStop={() => { if (stopId) { setStopping(true); void cancelWingmanAsk(stopId).then((ok) => { if (!ok) setStopping(false); }, () => setStopping(false)); } }}
                />
              )}
              {localSelected && wingmanStatus?.reason === 'runtime_unreachable' && (
                <div className={styles.assistantPanel} role="region" aria-label={t('wingman.title')}>
                  <p className={styles.assistantError}>{t('wingman.model.unreachable')}</p>
                </div>
              )}
              {noticeKind !== null && (
                <div className={styles.assistantPanel} role="region" aria-live="polite" aria-label={t('wingman.title')}>
                  <WingmanModelNotice progress={localSetup?.progress ?? null} kind={noticeKind} />
                </div>
              )}
              {wingman.state === 'error' && !modelPending && (
                <div className={styles.assistantPanel} role="region" aria-label={t('wingman.title')}>
                  <p className={styles.assistantError}>{t('search.ai.error')}</p>
                </div>
              )}
              {wingman.state === 'tooLong' && (
                <div className={styles.assistantPanel} role="region" aria-label={t('wingman.title')}>
                  <p className={styles.assistantError}>{t('wingman.error.tooLong')}</p>
                </div>
              )}
              {wingman.state === 'busy' && (
                <div className={styles.assistantPanel} role="region" aria-label={t('wingman.title')}>
                  <p className={styles.assistantError}>{t('wingman.busy')}</p>
                </div>
              )}
              {hasAnswer && wingman.exchange && (hideResults || lastAnswerOpen) && (
                <div className={styles.assistantPanel} role="region" aria-live="polite" aria-label={t('wingman.title')}>
                  <p className={classNames(styles.assistantQuestion, 'selectable')}>{wingman.exchange.question}</p>
                  {wingman.exchange.error && <p className={classNames(styles.assistantError, 'selectable')}>{wingman.exchange.error}</p>}
                  {wingman.exchange.answer && <WingmanMarkdown text={wingman.exchange.answer} />}
                  {wingman.exchange.stopped && <p className={styles.stoppedNote}>{t('wingman.stopped')}</p>}
                  {wingman.exchange.truncated && <p className={styles.stoppedNote}>{t('wingman.truncated')}</p>}
                  <WingmanActions actions={wingman.exchange.actions} />
                  <WingmanOptions
                    options={wingman.exchange.options ?? []}
                    disabled={asking}
                    onPick={(prompt) => { void askWingmanText(prompt); }}
                    onOpened={close}
                  />
                  <div className={styles.assistantFooter}>
                    <Button icon={<WingmanIcon size={16} />} onClick={openWingmanPage}>
                      {t('wingman.openPage')}
                    </Button>
                  </div>
                </div>
              )}
              {hasAnswer && wingman.exchange && !hideResults && !lastAnswerOpen && (
                <button type="button" className={styles.lastAnswer} onClick={() => setLastAnswerOpen(true)}>
                  <ChevronRight size={14} aria-hidden />
                  <span className={styles.lastAnswerText}>{wingman.exchange.question}</span>
                </button>
              )}
              {showWingmanBanner && (
                <WingmanBanner
                  onOpen={() => { bannerHint.dismiss(); openWingmanPage(); }}
                  onDismiss={bannerHint.dismiss}
                />
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
