import classNames from 'classnames';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { History, House, LayoutGrid, Lightbulb, ScanSearch, Send, Square, Trash2, Zap } from 'lucide-react';
import type { ConnectionState } from '../../../hooks/useServiceStatus';
import { useTranslation } from '../../../lib/i18n';
import { useWingmanStatus } from '../../../hooks/useWingmanStatus';
import { getWingmanActivity, subscribeWingmanActivity } from '../../../lib/wingmanActivity';
import { useWingmanAsk } from '../../../hooks/useWingmanAsk';
import { newDraftSessionKey, useWidgetSessions } from '../../../hooks/useWidgetSessions';
import { cancelWingmanAsk, clearWingmanStream, enableWingmanWithAllPermissions, fetchWingmanStream, type WingmanExchange } from '../../../api/wingman';
import { customEffectKey, refreshCustomEffects } from '../../../api/customEffects';
import { invalidateShaderSource } from '../../../api/lighting';
import { Button } from '../../common/Button/Button';
import { HoverTooltip } from '../../common/HoverTooltip/HoverTooltip';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { ConfirmModal } from '../../common/ConfirmModal/ConfirmModal';
import { EmptyState } from '../../common/EmptyState/EmptyState';
import { Notice } from '../../common/Notice/Notice';
import { Spinner } from '../../common/Spinner/Spinner';
import { Toggle } from '../../common/Toggle/Toggle';
import { useWingmanDebug } from '../../../hooks/useWingmanDebug';
import { DEV_TOOLS } from '../../../lib/devTools';
import { useHasMousePointer } from '../../../lib/pointerKind';
import { TextInput } from '../../common/TextInput/TextInput';
import { useToastSafe } from '../../common/Toast/Toast';
import { ServiceRequired } from '../ServiceRequired';
import { WingmanExchangeView, WingmanTypingExchange } from './WingmanExchangeView';
import { WingmanHistoryPanel } from './WingmanHistoryPanel';
import { useLocalAssistantSetup } from '../../../hooks/useLocalAssistantSetup';
import { WingmanSetup } from './WingmanSetup';
import type { UnifiedDevice } from '../../../hooks/useUnifiedDevices';
import { parseWingmanSubtab, type WingmanWidget } from '../../../api/wingmanWidgets';
import { getMarketplaceListing } from '../../../widgets/marketplaceRegistry';
import { InstallPlacementModal } from '../StorePage/InstallPlacementModal';
import { dashboardColumnsForWidth } from '../StorePage/installPlacement';
import { WingmanPreviewAddButton, WingmanPreviewSizeChips, WingmanWidgetsList, WingmanWidgetsPreviewPane, useWidgetsWorkspace, type WidgetsBlocked } from './WingmanWidgetsTab';
import { CHAT_MIN_HEIGHT, widgetAskPrompt, widgetTextLimit } from './widgetsWorkspace';
import { Tabs } from '../../common/Tabs/Tabs';
import { ViewHeader } from '../../common/ViewHeader/ViewHeader';
import { useIsFullscreen, usePageTabsSlot } from '../../../app/PageChrome';
import { WingmanModelControl } from './WingmanModelControl';
import { WingmanModelNotice } from './WingmanModelNotice';
import { WingmanCloudUsageSummary } from './WingmanCloudNotice';
import { WingmanCloudGate } from './WingmanCloudGate';
import { WingmanHome } from './WingmanHome';
import { ScanTab } from './scan/ScanTab';
import { WingmanLightingApplyButton, WingmanLightingList, WingmanLightingPreviewPane, useLightingWorkspace } from './WingmanLightingTab';
import {
  effectIdFromSessionKey,
  isLightingDraftKey,
  isWidgetDraftKey,
  lightingAskPrompt,
  lightingSessionKey,
  lightingTextLimit,
  newLightingDraftSessionKey,
  writtenEffectIdsFromExchange,
} from './lightingWorkspace';
import { requestScanIntent } from './scan/scanViewMemory';
import type { HomeExampleGroup } from './homeSummary';
import { useRefreshOnBillingChange, useWingmanCloud } from '../../../hooks/useWingmanCloud';
import { OFFICIAL_BUILD } from '../../../lib/officialBuild';
import { LOCAL_PROVIDER_IDS } from './premiumProvider';
import { loadChatDraft, saveChatDraft } from './chatDraft';
import { LIGHTING_TEMPLATES, WIDGET_TEMPLATES } from './templates';
import { WingmanOnboarding } from './WingmanOnboarding';
import { WINGMAN_CLOUD_FEATURE } from './wingmanCloud';
import { useWingmanProArrival } from './useWingmanProArrival';
import { useAppBilling } from '../../../lib/appBilling';
import { clearWingmanProIntent, markWingmanProIntent } from '../../../lib/wingmanProIntent';
import { appendExchange, formatCostUsd, modelForProvider, modelNoticeKind, prependOlder, totalCostUsd } from './wingmanUtils';
import styles from './WingmanPage.module.scss';

const LOAD_OLDER_THRESHOLD_PX = 80;

interface WingmanPageProps {
  serviceOnline: boolean;
  connectionState?: ConnectionState;
  /** The screens a widget can be added to, as the Marketplace install picker lists them. */
  devices?: readonly UnifiedDevice[];
  /** The route subtab: opens that tab, and for Widgets or Lighting effects with an item id selects it and focuses the composer to edit it. */
  tab?: string | null;
  /** False when the service renders without a GPU, so effect cards skip rendered thumbnails. */
  gpuAvailable?: boolean;
  /** Opens Account > Billing from a Wingman Pro notice. */
  onOpenBilling?: () => void;
  /** Opens Settings > Wingman, the only place the provider is switched. */
  onOpenSettings?: () => void;
  /** The user changed the page tab: the host records it as a history entry so Back returns to it. */
  onTabChange?: (subtab: string) => void;
}

const NO_DEVICES: readonly UnifiedDevice[] = [];

/** The whole Wingman stream: oldest at the top, newest at the bottom, older pages load on scroll up. */
export function WingmanPage({ serviceOnline, connectionState, devices = NO_DEVICES, tab: routeTab, gpuAvailable = true, onOpenBilling, onOpenSettings, onTabChange }: WingmanPageProps) {
  const { t } = useTranslation();
  const { push } = useToastSafe();
  const catchUpRef = useRef<() => Promise<unknown>>(undefined);
  const cloudRefreshRef = useRef<() => Promise<void>>(undefined);
  const [refusedResetsAt, setRefusedResetsAt] = useState<string | null>(null);
  // A finished ask spent Wingman Pro allowance, so the meter reads again with the stream.
  const { status, pending, refresh, setConfig } = useWingmanStatus(serviceOnline, () => { void catchUpRef.current?.(); void cloudRefreshRef.current?.(); });
  const cloud = useWingmanCloud(OFFICIAL_BUILD && serviceOnline, status);
  const { access: billingAccess } = useAppBilling();
  const entitled = billingAccess.status === 'on' && billingAccess.me.features.includes(WINGMAN_CLOUD_FEATURE);
  useEffect(() => { cloudRefreshRef.current = cloud.refresh; });
  useRefreshOnBillingChange(cloud.billingReadAt, refresh);
  const asker = useWingmanAsk();
  const { debug, enabled: debugOn, setEnabled: setDebugOn } = useWingmanDebug();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const inputWrapRef = useRef<HTMLDivElement>(null);
  const hasMouse = useHasMousePointer();

  const [exchanges, setExchanges] = useState<WingmanExchange[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderFailed, setOlderFailed] = useState(false);
  const [tab, setTab] = useState<'chat' | 'widgets' | 'lighting'>(() => {
    const routed = parseWingmanSubtab(routeTab).tab;
    return routed === 'widgets' || routed === 'lighting' ? routed : 'chat';
  });
  // The Scan tab keeps no draft or session of its own, so it sits beside the chat/widgets/lighting tabs rather than in them.
  const [scanOpen, setScanOpen] = useState(() => parseWingmanSubtab(routeTab).tab === 'scan');
  // Home is the Wingman Pro landing tab: it shows until the user (or a route) picks another tab.
  const [leftHome, setLeftHome] = useState(() => { const routed = parseWingmanSubtab(routeTab).tab; return routed !== null && routed !== 'home'; });
  const homeTab = cloud.selected && !leftHome;
  const scanTab = cloud.selected && scanOpen && leftHome;
  const widgetsTab = !homeTab && !scanTab && tab === 'widgets';
  const lightingTab = !homeTab && !scanTab && tab === 'lighting';
  // One draft per tab, so text typed on one tab is never wiped by the others, and an ask that resolves later
  // can restore its own text without overwriting what was typed since. Only the chat's outlives the page: the other
  // two belong to the item selected on their tab.
  const [chatDraft, setChatDraft] = useState(loadChatDraft);
  useEffect(() => { saveChatDraft(chatDraft); }, [chatDraft]);
  const [itemDrafts, setItemDrafts] = useState<Record<'widgets' | 'lighting', string>>({ widgets: '', lighting: '' });
  const [confirmClear, setConfirmClear] = useState(false);
  const [placing, setPlacing] = useState<{ widget: WingmanWidget; dashboardColumns: number } | null>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  // Which tab started the last ask, so its notices show there and not on the other tabs.
  const [askOrigin, setAskOrigin] = useState<'chat' | 'widgets' | 'lighting'>('chat');
  // The suggested prompts belong to a new widget or lighting effect that has not been started: any message sent spends them, and + brings them back.
  const [suggestionsSpent, setSuggestionsSpent] = useState(false);
  const [lightingSuggestionsSpent, setLightingSuggestionsSpent] = useState(false);
  // The user started a first widget or effect on this tab, so the preview and chat stand in for the intro until one is made.
  const [composing, setComposing] = useState(false);
  useEffect(() => { setComposing(false); }, [tab]);
  const draft = tab === 'chat' ? chatDraft : itemDrafts[tab];
  const editDraft = (which: 'chat' | 'widgets' | 'lighting', next: string | ((cur: string) => string)) => {
    const edited = (cur: string) => (typeof next === 'function' ? next(cur) : next);
    if (which === 'chat') setChatDraft(edited);
    else setItemDrafts((cur) => ({ ...cur, [which]: edited(cur[which]) }));
  };
  const workspace = useWidgetsWorkspace(serviceOnline && widgetsTab);
  const lightingWorkspace = useLightingWorkspace(serviceOnline && lightingTab);
  // Every widget and lighting effect has its own conversation; an unsaved item uses a draft key until its save lands.
  const sessions = useWidgetSessions();
  const lightingSessions = useWidgetSessions();
  const [draftKey, setDraftKey] = useState(newDraftSessionKey);
  const [lightingDraftKey, setLightingDraftKey] = useState(newLightingDraftSessionKey);
  // A running new-item ask keeps the chat on its draft until the user picks an item on that tab: a newly created item takes
  // the selection while the ask still runs, and the chat must not jump to it (or to another item) before the answer lands.
  const [askSession, setAskSession] = useState<string | null>(null);
  const [widgetPickedDuringAsk, setWidgetPickedDuringAsk] = useState(false);
  const [lightingPickedDuringAsk, setLightingPickedDuringAsk] = useState(false);
  const widgetDraftAsking = asker.state === 'loading' && askOrigin === 'widgets' && askSession !== null && isWidgetDraftKey(askSession) && !widgetPickedDuringAsk;
  const widgetSessionKey = widgetDraftAsking ? askSession : workspace.changing?.id ?? draftKey;
  const lightingDraftAsking = asker.state === 'loading' && askOrigin === 'lighting' && askSession !== null && isLightingDraftKey(askSession) && !lightingPickedDuringAsk;
  const lightingSessionKeyCurrent = lightingDraftAsking
    ? askSession
    : lightingWorkspace.changing
      ? lightingSessionKey(lightingWorkspace.changing.id)
      : lightingDraftKey;
  const activeSessionKey = widgetsTab ? widgetSessionKey : lightingTab ? lightingSessionKeyCurrent : null;
  const activeSessionKeyRef = useRef(activeSessionKey);
  const activeTabRef = useRef<'chat' | 'widgets' | 'lighting'>(tab);
  useEffect(() => {
    activeSessionKeyRef.current = activeSessionKey;
    activeTabRef.current = widgetsTab ? 'widgets' : lightingTab ? 'lighting' : 'chat';
  }, [activeSessionKey, widgetsTab, lightingTab]);
  const viewSession = widgetsTab
    ? sessions.get(widgetSessionKey)
    : lightingTab
      ? lightingSessions.get(lightingSessionKeyCurrent)
      : null;
  const widgetIds = workspace.widgets;
  const { prune: pruneSessions, refresh: refreshSession, loadOlder: loadOlderSession } = sessions;
  const { prune: pruneLightingSessions, refresh: refreshLightingSession, loadOlder: loadOlderLightingSession } = lightingSessions;
  // Only once the list has really been read: before that, after a failed fetch, off the tab or offline it is empty and says nothing.
  const widgetsLoaded = workspace.widgetsLoaded;
  const widgetsLoadedRef = useRef(widgetsLoaded);
  const widgetIdsRef = useRef<ReadonlySet<string>>(new Set());
  useEffect(() => {
    widgetsLoadedRef.current = widgetsLoaded;
    widgetIdsRef.current = new Set(widgetIds.map(w => w.id));
  }, [widgetsLoaded, widgetIds]);
  useEffect(() => { if (widgetsTab && widgetsLoaded) pruneSessions(new Set(widgetIds.map(w => w.id))); }, [widgetsTab, widgetsLoaded, widgetIds, pruneSessions]);
  const lightingEffects = lightingWorkspace.effects;
  const lightingLoaded = lightingWorkspace.effectsLoaded;
  const madeHere = widgetsTab ? widgetIds.length : lightingEffects.length;
  useEffect(() => { if (madeHere > 0) setComposing(false); }, [madeHere]);
  const lightingLoadedRef = useRef(lightingLoaded);
  const lightingEffectIdsRef = useRef<ReadonlySet<string>>(new Set());
  useEffect(() => {
    lightingLoadedRef.current = lightingLoaded;
    lightingEffectIdsRef.current = new Set(lightingEffects.map(e => e.id));
  }, [lightingLoaded, lightingEffects]);
  useEffect(() => {
    if (lightingTab && lightingLoaded) {
      pruneLightingSessions(new Set(lightingEffects.map(e => lightingSessionKey(e.id))), isLightingDraftKey);
    }
  }, [lightingTab, lightingLoaded, lightingEffects, pruneLightingSessions]);
  // Opening an item's chat reads its conversation from the service; an unattached draft has nothing stored yet.
  useEffect(() => {
    if (serviceOnline && widgetsTab && workspace.changing) void refreshSession(workspace.changing.id);
  }, [serviceOnline, widgetsTab, workspace.changing, refreshSession]);
  useEffect(() => {
    if (serviceOnline && lightingTab && lightingWorkspace.changing) void refreshLightingSession(lightingSessionKey(lightingWorkspace.changing.id));
  }, [serviceOnline, lightingTab, lightingWorkspace.changing, refreshLightingSession]);
  // Bumped when the route asks to edit a widget or effect, so the composer takes focus once that item is selected.
  const [focusRequest, setFocusRequest] = useState(0);
  const { select: selectInWorkspace } = workspace;
  const { select: selectEffect } = lightingWorkspace;
  useEffect(() => {
    const { tab: parsedTab, widgetId, effectId } = parseWingmanSubtab(routeTab);
    // No subtab is the landing state (the sidebar entry): Home, so a later tab change and Back return to it.
    const routedTab = parsedTab ?? 'home';
    if (routedTab === 'home') { setScanOpen(false); setLeftHome(false); return; }
    setScanOpen(routedTab === 'scan');
    if (routedTab !== 'scan') setTab(routedTab);
    setLeftHome(true);
    if (widgetId) selectInWorkspace(widgetId);
    if (effectId) selectEffect(effectId);
    if (widgetId || effectId || routedTab === 'chat') setFocusRequest(n => n + 1);
  }, [routeTab, selectInWorkspace, selectEffect]);
  // The one way to change tabs: the view and the route move together, so Back always lands where the user was.
  const goTab = (key: 'home' | 'scan' | 'chat' | 'widgets' | 'lighting') => {
    setLeftHome(key !== 'home');
    setScanOpen(key === 'scan');
    if (key === 'chat' || key === 'widgets' || key === 'lighting') setTab(key);
    onTabChange?.(key);
  };
  const tabsSlot = usePageTabsSlot();
  const fullscreen = useIsFullscreen();
  // A cancel is on its way; the Stop button holds until the ask returns its stopped exchange.
  const [stopping, setStopping] = useState(false);

  const scrollerRef = useRef<HTMLDivElement>(null);
  // Bumped by Clear so an older-page fetch that resolves afterwards is dropped.
  const generation = useRef(0);
  const activity = useSyncExternalStore(subscribeWingmanActivity, getWingmanActivity);

  useEffect(() => {
    if (!serviceOnline) return;
    let cancelled = false;
    const gen = generation.current;
    fetchWingmanStream().then((page) => {
      if (cancelled) return;
      if (gen !== generation.current) {
        setLoading(false);
        return;
      }
      if (page) {
        setLoadFailed(false);
        setExchanges((cur) => prependOlder(cur, page.exchanges));
        setHasMore(page.hasMore);
      } else {
        setLoadFailed(true);
      }
      setLoading(false);
    }).catch(() => {
      if (cancelled) return;
      setLoadFailed(true);
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [serviceOnline]);

  const loadOlder = useCallback(async () => {
    if (widgetsTab) {
      await loadOlderSession(widgetSessionKey);
      return;
    }
    if (lightingTab) {
      await loadOlderLightingSession(lightingSessionKeyCurrent);
      return;
    }
    const oldest = exchanges[0];
    if (!oldest || !hasMore || loadingOlder) return;
    const gen = generation.current;
    setLoadingOlder(true);
    const page = await fetchWingmanStream(oldest.id).catch(() => null);
    if (gen !== generation.current) return;
    setLoadingOlder(false);
    setOlderFailed(!page);
    if (!page) return;
    const loaded = new Set(exchanges.map((e) => e.id));
    const added = page.exchanges.some((e) => !loaded.has(e.id));
    setExchanges((cur) => prependOlder(cur, page.exchanges));
    setHasMore(added && page.hasMore);
  }, [exchanges, hasMore, loadingOlder, widgetsTab, lightingTab, widgetSessionKey, lightingSessionKeyCurrent, loadOlderSession, loadOlderLightingSession]);

  // The stream is column-reverse: scrollTop is 0 at the newest end and negative going up.
  const nearOldestEdge = () => {
    const el = scrollerRef.current;
    return !!el && el.scrollHeight - el.clientHeight + el.scrollTop < LOAD_OLDER_THRESHOLD_PX;
  };

  const onScroll = () => {
    if (nearOldestEdge()) void loadOlder();
  };

  // A first page shorter than the viewport cannot scroll, so fetch further pages until it can.
  useEffect(() => {
    const el = scrollerRef.current;
    const more = viewSession ? viewSession.hasMore && !viewSession.loading && !viewSession.failed : hasMore && !loadingOlder && !olderFailed;
    if (el && more && el.scrollHeight <= el.clientHeight + LOAD_OLDER_THRESHOLD_PX) void loadOlder();
  }, [exchanges, hasMore, loadingOlder, olderFailed, loadOlder, viewSession]);

  const catchUp = useCallback(async () => {
    const gen = generation.current;
    const page = await fetchWingmanStream().catch(() => null);
    if (!page || gen !== generation.current) return null;
    setLoadFailed(false);
    setExchanges((cur) => page.exchanges.reduce(appendExchange, cur));
    // An ask that ended elsewhere may have answered in the session chat on screen.
    const curKey = activeSessionKeyRef.current;
    if (activeTabRef.current === 'widgets' && curKey && !isWidgetDraftKey(curKey)) void refreshSession(curKey);
    if (activeTabRef.current === 'lighting' && curKey && !isLightingDraftKey(curKey)) void refreshLightingSession(curKey);
    return page.exchanges;
  }, [refreshSession, refreshLightingSession]);
  useEffect(() => { catchUpRef.current = catchUp; }, [catchUp]);

  // An ask from any surface (the search bar) ending means the stream has a new exchange.
  const finishedSeen = useRef(activity.finished);
  useEffect(() => {
    if (activity.finished === finishedSeen.current) return;
    finishedSeen.current = activity.finished;
    void catchUp();
    void refresh();
  }, [activity.finished, catchUp, refresh]);

  // An ask starting anywhere makes the service report it as pending; read that so the page shows and polls it.
  useEffect(() => {
    if (activity.active > 0) void refresh();
  }, [activity.active, refresh]);

  // 'running': the request failed on the way but the service is still running it, so its text must not come back to be sent twice.
  // `session` is the item chat the ask belongs to; no session asks in the main stream.
  const send = async (override?: string, origin: 'chat' | 'widgets' | 'lighting' = 'chat', session?: string): Promise<WingmanExchange | 'running' | null> => {
    const text = (override ?? draft).trim();
    if (!text || asker.state === 'loading' || pending || activity.active > 0) return null;
    setLeftHome(true);
    setAskOrigin(origin);
    setAskSession(session ?? null);
    if (origin === 'widgets') {
      setWidgetPickedDuringAsk(false);
      setSuggestionsSpent(true);
    }
    if (origin === 'lighting') {
      setLightingPickedDuringAsk(false);
      setLightingSuggestionsSpent(true);
    }
    if (override === undefined) editDraft('chat', '');
    const store = origin === 'lighting' ? lightingSessions : sessions;
    const knownBefore = new Set((session ? store.get(session).exchanges : exchanges).map((e) => e.id));
    const result = await asker.ask(text, session);
    if (!result) return null;
    let sent: WingmanExchange | null = null;
    if (result.kind === 'ok') {
      sent = result.exchange;
      if (origin === 'lighting' && session) {
        const writtenIds = writtenEffectIdsFromExchange(result.exchange);
        for (const id of writtenIds) invalidateShaderSource(customEffectKey(id));
        void refreshCustomEffects();
        if (result.sessionId === null) {
          // Owner deleted mid-turn: the service persisted nothing, so drop any stale client entry instead of appending a ghost session.
          lightingSessions.drop(session);
        } else {
          const landed = result.sessionId || session;
          const attachedId = landed !== session ? effectIdFromSessionKey(landed) : null;
          const focusId = attachedId ?? writtenIds[0] ?? null;
          if (focusId) lightingWorkspace.notifyWritten(focusId, writtenIds);
          // The service attaches a new-effect draft onto `effect-<id>` when create_lighting_effect saves.
          if (landed !== session) {
            lightingSessions.rekey(session, landed);
            setLightingDraftKey((cur) => (cur === session ? newLightingDraftSessionKey() : cur));
          }
          const landedEffectId = effectIdFromSessionKey(landed);
          const ownerGone = landedEffectId !== null
            && landed === session
            && lightingLoadedRef.current
            && !lightingEffectIdsRef.current.has(landedEffectId)
            && !writtenIds.includes(landedEffectId);
          if (ownerGone) lightingSessions.drop(landed);
          else lightingSessions.append(landed, result.exchange);
        }
      } else if (session) {
        if (result.sessionId === null) {
          sessions.drop(session);
        } else {
          // The answer belongs to the session the ask was sent in, wherever the selection is now. A draft that made a widget moves onto it.
          const landed = result.sessionId || session;
          if (landed !== session) {
            sessions.rekey(session, landed);
            setDraftKey((cur) => (cur === session ? newDraftSessionKey() : cur));
          }
          const ownerGone = !isWidgetDraftKey(landed)
            && landed === session
            && widgetsLoadedRef.current
            && !widgetIdsRef.current.has(landed);
          if (ownerGone) sessions.drop(landed);
          else sessions.append(landed, result.exchange);
        }
      } else {
        setExchanges((cur) => appendExchange(cur, result.exchange));
      }
      asker.reset();
    } else if (result.kind === 'busy' || result.kind === 'tooLong' || result.kind === 'unavailable') {
      if (override === undefined) editDraft('chat', (cur) => (cur === '' ? text : cur));
      // A refusal for a used-up allowance names the reset time; the notice shows it when the status does not.
      if (result.kind === 'unavailable') setRefusedResetsAt(result.reason === 'allowance_exhausted' ? result.resetsAt ?? null : null);
      await refresh();
      return null;
    } else {
      // The request failed on the way, but the service may still have run it: count it as sent when the stream or the pending ask shows it.
      let caught: WingmanExchange[] | null;
      let recoveredAttachedId: string | null = null;
      if (origin === 'lighting' && session) {
        const page = await lightingSessions.refresh(session);
        // The service may have moved a draft onto the lighting effect it created before the request failed.
        if (page?.sessionId && page.sessionId !== session) {
          lightingSessions.rekey(session, page.sessionId);
          setLightingDraftKey((cur) => (cur === session ? newLightingDraftSessionKey() : cur));
          recoveredAttachedId = effectIdFromSessionKey(page.sessionId);
          if (recoveredAttachedId) lightingWorkspace.select(recoveredAttachedId);
          void lightingSessions.refresh(page.sessionId);
        }
        void refreshCustomEffects();
        caught = page?.exchanges ?? null;
      } else if (session) {
        const page = await sessions.refresh(session);
        // The service may have moved a draft onto the widget it created before the request failed.
        if (page?.sessionId && page.sessionId !== session) {
          sessions.rekey(session, page.sessionId);
          setDraftKey((cur) => (cur === session ? newDraftSessionKey() : cur));
          workspace.select(page.sessionId);
          void sessions.refresh(page.sessionId);
        }
        caught = page?.exchanges ?? null;
      } else {
        caught = await catchUp();
      }
      const latest = await refresh();
      // Only an exchange that was not in the stream before this ask can be its result, newest first, so a repeated question never matches an old answer.
      sent = caught?.slice().reverse().find((e) => e.question === text && !knownBefore.has(e.id)) ?? null;
      if (sent && origin === 'lighting' && session) {
        const writtenIds = writtenEffectIdsFromExchange(sent);
        for (const id of writtenIds) invalidateShaderSource(customEffectKey(id));
        const focusId = recoveredAttachedId ?? writtenIds[0] ?? null;
        if (focusId) lightingWorkspace.notifyWritten(focusId, writtenIds);
      }
      if (sent) asker.reset();
      else if (latest?.pending?.question === text) return 'running';
    }
    void refresh();
    return sent;
  };

  // A target widget turns the request into a change of it. The box clears when the ask is sent, so a follow-up can be
  // typed while it runs; a request that did not go through comes back unless something was typed meanwhile.
  const submitWidgets = async (request: string, target = workspace.changing, fromBox = true) => {
    const text = request.trim();
    if (!text || widgetsBlocked !== null) return;
    if (fromBox) editDraft('widgets', '');
    const sent = await send(widgetAskPrompt(t, text, target), 'widgets', target?.id ?? draftKey);
    if (sent === null && fromBox) editDraft('widgets', (cur) => (cur === '' ? request : cur));
  };

  // Mirrors submitWidgets for the Lighting effects tab: each effect uses its server-side `effect-<id>` session key.
  const submitLighting = async (request: string, target = lightingWorkspace.changing, fromBox = true) => {
    const text = request.trim();
    if (!text || inputLocked) return;
    if (fromBox) editDraft('lighting', '');
    const targetSession = target ? lightingSessionKey(target.id) : lightingDraftKey;
    const sent = await send(lightingAskPrompt(t, text, target), 'lighting', targetSession);
    if (sent === null && fromBox) editDraft('lighting', (cur) => (cur === '' ? request : cur));
  };

  // A Home example opens the tab it belongs to and sends its prompt there: Build goes through the widget flow.
  const runHomePrompt = (prompt: string, group: HomeExampleGroup) => {
    if (group === 'build') {
      goTab('widgets');
      void submitWidgets(prompt, null, false);
    } else {
      goTab('chat');
      void send(prompt);
    }
  };

  // Ask Wingman on a scan row: the question waits in the chat box for the user to send or reword.
  const askAboutItem = (prompt: string) => {
    // A history entry, so Back returns to the Scan tab the question came from.
    goTab('chat');
    if (prompt) editDraft('chat', prompt);
  };

  const clearStream = async () => {
    setConfirmClear(false);
    generation.current += 1;
    if (await clearWingmanStream()) {
      generation.current += 1;
      setLoadingOlder(false);
      setOlderFailed(false);
      setExchanges([]);
      setHasMore(false);
      asker.reset();
    } else {
      push({ title: t('wingman.clear.error') });
    }
  };

  const ownAsking = asker.state === 'loading';
  const asking = ownAsking || pending !== null;
  const pendingQuestion = ownAsking ? asker.question : pending?.question ?? null;
  // The typing row shows in the chat the running ask belongs to: an item's own session, or the main one for no session.
  const pendingSession = ownAsking ? askSession : pending?.sessionId ?? null;
  // After a remount the ask's draft key is not this page's: a running new-item ask shows in its tab's open draft chat.
  const typingHere = asking && pendingQuestion !== null && (
    widgetsTab
      ? pendingSession === widgetSessionKey || (!ownAsking && pendingSession !== null && isWidgetDraftKey(pendingSession) && isWidgetDraftKey(widgetSessionKey))
      : lightingTab
        ? pendingSession === lightingSessionKeyCurrent || (!ownAsking && pendingSession !== null && isLightingDraftKey(pendingSession) && isLightingDraftKey(lightingSessionKeyCurrent))
        : pendingSession === null
  );
  const busy = asker.state === 'busy' && pending === null;
  const unavailable = status !== null && !status.available;
  const localProvider = status?.providers.find((p) => LOCAL_PROVIDER_IDS.includes(p.id));
  const localSelected = status !== null && localProvider?.id === status.provider;
  // The service calls Wingman available once the local runtime is up, even before any model is installed or
  // while one downloads, so setup-vs-chat follows the assistant status instead.
  // While setup shows, the Wingman Local rows poll the same endpoint themselves; this page stays quiet.
  const setupShownRef = useRef(false);
  const { assistant, setup: localSetup, refresh: refreshLocalSetup, apply: applyAssistant } = useLocalAssistantSetup(serviceOnline && localSelected, setupShownRef);
  // No installed, usable model means no chat: the setup shows instead, with the live download progress.
  // Setup shows while the selected model is not installed, a runtime install or model download runs, or the runtime
  // failed. A runtime that is only starting, or a model that is loading, keeps the chat and shows a notice.
  const setupResuming = status?.reason === 'model_not_installed' || (localSetup !== null && (localSetup.inFlight || localSetup.runtimeError));
  // A selected model that is gone while another is installed still needs the setup rows to download or pick one.
  const needsModel = localSelected && (status?.reason === 'model_not_installed' || status?.reason === 'no_model');
  const localSetupOpen = needsModel || (localSetup !== null && (setupResuming || !localSetup.hasModel));
  const runtimeUnreachable = localSelected && status?.reason === 'runtime_unreachable';
  const noticeKind = modelNoticeKind(localSetup, status);
  const modelPending = noticeKind !== null;
  const showSetup = status !== null && (choosing || localSetupOpen || (!loading && !loadFailed && !status.available && exchanges.length === 0 && !asking && !cloud.selected));
  useEffect(() => { setupShownRef.current = showSetup; }, [showSetup]);
  // The selected cloud provider cannot run: its own notice names the reason in place of the generic one.
  const cloudReason = cloud.selected && unavailable ? cloud.unavailable : null;
  const cloudBlocked = cloudReason && cloudReason.reason === 'allowance_exhausted' && cloudReason.resetsAt === null
    ? { ...cloudReason, resetsAt: refusedResetsAt }
    : cloudReason;
  const working = asking || activity.active > 0;
  // The field stays editable while Wingman works; only an unusable Wingman locks it.
  const inputLocked = unavailable || status === null;
  const interactionBlocked = working || inputLocked;

  useEffect(() => {
    if (!working) setStopping(false);
  }, [working]);

  // Own ask: the id sent with it. An ask from another surface: the id the status reports. Unknown yet: Stop stays disabled.
  const stopId = asker.state === 'loading' ? asker.askId : pending?.id ?? null;
  const stop = async () => {
    if (!stopId) return;
    setStopping(true);
    if (!(await cancelWingmanAsk(stopId).catch(() => false))) setStopping(false);
  };

  const ensureEnabled = async (): Promise<boolean> => {
    if (status?.enabled !== false) return true;
    const ok = await enableWingmanWithAllPermissions().catch(() => null);
    await refresh();
    return ok !== null;
  };

  useWingmanProArrival({ status, entitled, blocked: asking || setupResuming, enable: ensureEnabled, choose: (patch) => setConfig(patch).then(() => setChoosing(false)), refresh });

  // Focus the field whenever it becomes usable (page ready, ask done, option tapped); never on touch-only surfaces.
  useEffect(() => {
    if (!interactionBlocked && hasMouse && !showSetup) inputWrapRef.current?.querySelector('input')?.focus();
  }, [interactionBlocked, hasMouse, showSetup]);
  // An edit request from the dashboard or the Lighting page always puts the cursor in the composer, on any pointer.
  useEffect(() => {
    if (focusRequest > 0 && !interactionBlocked && !showSetup) inputWrapRef.current?.querySelector('input')?.focus();
  }, [focusRequest, interactionBlocked, showSetup]);

  // Choosing Local turns everything on: master, every permission, and the local provider.
  const chooseLocal = async (): Promise<boolean> => {
    const ok = await enableWingmanWithAllPermissions().catch(() => null);
    if (ok === null) return false;
    if (localProvider && status && status.provider !== localProvider.id) {
      await setConfig({ provider: localProvider.id, model: modelForProvider(localProvider, status.model) });
    } else {
      await refresh();
    }
    return true;
  };

  const switchToLocal = async () => {
    if (localProvider && status && status.provider !== localProvider.id) await setConfig({ provider: localProvider.id, model: localProvider.models[0]?.id });
    else await refresh();
    setChoosing(false);
  };

  const scrollToExchange = (exchangeId: string) => {
    scrollerRef.current?.querySelector(`[data-exchange-id="${exchangeId}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setDrawerOpen(false);
  };

  const widgetLimit = widgetTextLimit(t, workspace.changing);
  // The fixed wording around a change is longer than a create's, so a draft already typed can outgrow the limit.
  useEffect(() => { editDraft('widgets', (d) => (d.length > widgetLimit ? d.slice(0, widgetLimit) : d)); }, [widgetLimit]);
  const lightingLimit = lightingTextLimit(t, lightingWorkspace.changing);
  useEffect(() => { editDraft('lighting', (d) => (d.length > lightingLimit ? d.slice(0, lightingLimit) : d)); }, [lightingLimit]);

  const selectWidget = (id: string) => {
    setWidgetPickedDuringAsk(true);
    workspace.select(id);
    setDrawerOpen(false);
  };

  const selectLighting = (id: string) => {
    setLightingPickedDuringAsk(true);
    lightingWorkspace.select(id);
    setDrawerOpen(false);
  };

  const switchTab = (key: string) => {
    goTab(key === 'home' || key === 'scan' || key === 'widgets' || key === 'lighting' ? key : 'chat');
    setDrawerOpen(false);
  };

  // What stands in the way of an ask: the Wingman Pro gate, the off switch with its CTA, or the generic unavailable line.
  const blockedNotice = cloudBlocked
            ? <WingmanCloudGate unavailable={cloudBlocked} onOpenBilling={cloud.canOpenBilling && onOpenBilling ? () => { markWingmanProIntent(); onOpenBilling(); } : undefined} onSubscribeStart={markWingmanProIntent} onSubscribeFailed={clearWingmanProIntent} onOpenSettings={onOpenSettings} />
            : unavailable && status?.enabled === false
              ? <Notice tone="warning" role="status" actions={<Button size="sm" tone="accent" onClick={() => { void ensureEnabled(); }}>{t('wingman.turnOn')}</Button>}>{t('wingman.off')}</Notice>
              : unavailable ? <Notice tone="warning" role="status">{t('wingman.unavailable')}</Notice> : undefined;

  if (!serviceOnline) {
    return (
      <div className={styles.page}>
        <ServiceRequired page="nexus" state={connectionState} />
      </div>
    );
  }

  const activeTabKey = scanTab ? 'scan' : homeTab ? 'home' : tab;
  const tabDefs = [
    ...(cloud.selected ? [{ key: 'home', label: t('wingman.home.tab'), icon: <House size={14} aria-hidden /> }] : []),
    ...(cloud.selected ? [{ key: 'scan', label: t('wingman.scan.tab'), icon: <ScanSearch size={14} aria-hidden /> }] : []),
    { key: 'chat', label: t('wingman.actions.tab'), icon: <Zap size={14} aria-hidden /> },
    { key: 'widgets', label: t('wingman.widgets.tab'), icon: <LayoutGrid size={14} aria-hidden /> },
    { key: 'lighting', label: t('wingman.lighting.tab'), icon: <Lightbulb size={14} aria-hidden /> },
  ];
  const authoringProvider = status?.providers.find((p) => p.id === status.provider);
  const widgetsBlocked: WidgetsBlocked | null = status === null ? 'unavailable'
    : status.enabled === false ? 'off'
    : !status.available ? 'unavailable'
    : authoringProvider?.supportsAuthoring === true ? null : 'unsupported';
  const ownAsk = askOrigin === tab;
  // Nothing made yet, nothing being made and nothing typed: the tab explains itself in place of an empty preview and chat. A model that
  // is still loading or unreachable keeps the chat, which holds those notices.
  const nothingMade = widgetsTab ? widgetsLoaded && widgetIds.length === 0 : lightingTab && lightingLoaded && lightingEffects.length === 0;
  const introShown = nothingMade && !composing && draft === '' && !typingHere && !modelPending && !runtimeUnreachable && !(ownAsk && asker.state !== 'idle' && asker.state !== 'success') && (viewSession?.exchanges.length ?? 0) === 0;
  const startWidget = () => { setWidgetPickedDuringAsk(true); workspace.startNew(); setDraftKey(newDraftSessionKey()); setSuggestionsSpent(false); setComposing(true); setFocusRequest(n => n + 1); setDrawerOpen(false); };
  const startEffect = () => { setLightingPickedDuringAsk(true); lightingWorkspace.startNew(); setLightingDraftKey(newLightingDraftSessionKey()); setLightingSuggestionsSpent(false); setComposing(true); setFocusRequest(n => n + 1); setDrawerOpen(false); };
  const drawerLabel = widgetsTab
    ? t('wingman.widgets.catalog.title')
    : lightingTab
      ? t('wingman.lighting.catalog.title')
      : t('wingman.history.title');
  // Everything that sits beside the tabs: on one row with them, never below, so nothing pushes the content down.
  // At narrow widths the secondary controls drop away and the rest turns icon-only.
  const modeControls = (
    <div className={styles.modeControls}>
      {debug && exchanges.length > 0 && (
        <span className={classNames(styles.totalCost, styles.optional)}>{t('wingman.cost.total', { cost: formatCostUsd(totalCostUsd(exchanges)) })}</span>
      )}
      {cloud.selected && cloud.usage && (
        <WingmanCloudUsageSummary usage={cloud.usage} className={styles.optional} />
      )}
      {assistant && (
        <div className={styles.optional}>
          <WingmanModelControl assistant={assistant} serviceOnline={serviceOnline} onStatus={applyAssistant} askPending={asking} />
        </div>
      )}
      {DEV_TOOLS && (
        <label className={classNames(styles.debugToggle, styles.optional)}>
          <span>{t('wingman.debug')}</span>
          <Toggle checked={debugOn} onChange={setDebugOn} ariaLabel={t('wingman.debug')} size="sm" />
        </label>
      )}
      {!homeTab && !scanTab && <HoverTooltip body={drawerLabel}>
        <Button
          size="sm"
          className={styles.drawerToggle}
          icon={widgetsTab ? <LayoutGrid size={14} /> : lightingTab ? <Lightbulb size={14} /> : <History size={14} />}
          aria-label={drawerLabel}
          aria-pressed={drawerOpen}
          onClick={() => setDrawerOpen((o) => !o)}
        />
      </HoverTooltip>}
      {!homeTab && !scanTab && !lightingTab && !widgetsTab && <HoverTooltip body={t('wingman.clear.button')}>
        <Button size="sm" icon={<Trash2 size={14} />} aria-label={t('wingman.clear.button')} onClick={() => setConfirmClear(true)} disabled={asking || exchanges.length === 0}>
          <span className={styles.narrowHide}>{t('wingman.clear.button')}</span>
        </Button>
      </HoverTooltip>}
    </div>
  );

  return (
    <div className={styles.page} ref={pageRef}>
      {!showSetup && (fullscreen && tabsSlot
        ? createPortal(
          <div className={styles.fullscreenTabRow}>
            <Tabs tabs={tabDefs} activeKey={activeTabKey} onChange={switchTab} ariaLabel={t('wingman.title')} />
            {modeControls}
          </div>,
          tabsSlot,
        )
        : <ViewHeader title={t('wingman.title')} tabs={tabDefs} activeTab={activeTabKey} onTabChange={switchTab} tabActions={modeControls} />)}

      {showSetup && status ? (
        <WingmanSetup
          status={status}
          serviceOnline={serviceOnline}
          onEnable={ensureEnabled}
          onChooseLocal={chooseLocal}
          onLocalReady={() => { void refreshLocalSetup(); void switchToLocal(); }}
          resumeLocal={setupResuming}
          onChooseProvider={(patch) => { void setConfig(patch).then(() => setChoosing(false)); }}
          onCancel={choosing && status.available ? () => setChoosing(false) : undefined}
          cloudBlocked={cloud.unavailable ? <WingmanCloudGate unavailable={cloud.unavailable} onOpenBilling={cloud.canOpenBilling && onOpenBilling ? () => { markWingmanProIntent(); onOpenBilling(); } : undefined} onSubscribeStart={markWingmanProIntent} onSubscribeFailed={clearWingmanProIntent} variant="card" /> : undefined}
        />
      ) : homeTab ? (
        <WingmanHome
          serviceOnline={serviceOnline}
          blocked={blockedNotice}
          disabled={interactionBlocked}
          onRun={runHomePrompt}
          onOpenScan={() => { requestScanIntent('cleanup'); goTab('scan'); }}
          onOpenWidgets={() => goTab('widgets')}
          onOpenLighting={() => goTab('lighting')}
          onOpenScanNew={() => { requestScanIntent('new'); goTab('scan'); }}
        />
      ) : scanTab ? (
        <ScanTab serviceOnline={serviceOnline} onAsk={askAboutItem} askBlocked={blockedNotice} askBusy={asking || activity.active > 0} />
      ) : (
        <div className={styles.body}>
          <div
            className={styles.mainColumn}
            // Measured only while a tab shows a preview; the chat's own minimum comes from the same constant the preview math uses.
            ref={widgetsTab ? workspace.columnRef : lightingTab ? lightingWorkspace.columnRef : undefined}
            style={{ '--wingman-chat-min': `${CHAT_MIN_HEIGHT}px` } as CSSProperties}
          >
          {introShown ? (
            <WingmanOnboarding
              key={tab}
              kind={widgetsTab ? 'widgets' : 'lighting'}
              notice={blockedNotice ?? (widgetsTab && widgetsBlocked === 'unsupported' ? <Notice tone="info" role="status">{t('wingman.widgets.needsCloud')}</Notice> : undefined)}
              disabled={interactionBlocked || (widgetsTab && widgetsBlocked !== null)}
              onTemplate={(prompt) => { setComposing(true); void (widgetsTab ? submitWidgets(prompt, null, false) : submitLighting(prompt, null, false)); }}
              onDescribe={widgetsTab ? startWidget : startEffect}
            />
          ) : (
          <>
          {widgetsTab && (
            <div ref={workspace.previewBlockRef}>
            <SettingsSection
              title={t('wingman.widgets.preview.title')}
              ariaLabel={t('wingman.widgets.preview.title')}
              titleAction={<WingmanPreviewAddButton workspace={workspace} onAdd={(widget) => setPlacing({ widget, dashboardColumns: dashboardColumnsForWidth(pageRef.current?.clientWidth ?? 0) })} />}
              action={<WingmanPreviewSizeChips workspace={workspace} />}
              boxClassName={styles.previewBox}
            >
              <WingmanWidgetsPreviewPane workspace={workspace} />
            </SettingsSection>
            </div>
          )}
          {lightingTab && (
            <div ref={lightingWorkspace.previewBlockRef}>
            <SettingsSection
              title={t('wingman.widgets.preview.title')}
              ariaLabel={t('wingman.widgets.preview.title')}
              titleAction={<WingmanLightingApplyButton workspace={lightingWorkspace} />}
              boxClassName={styles.previewBox}
            >
              <WingmanLightingPreviewPane workspace={lightingWorkspace} />
            </SettingsSection>
            </div>
          )}
          <SettingsSection title={t('wingman.chat.title')} ariaLabel={t('wingman.chat.title')} fill flush className={styles.chatSection} boxClassName={styles.chat}>
            <div
              className={styles.stream}
              ref={scrollerRef}
              onScroll={onScroll}
              role="log"
              aria-label={t('wingman.stream.label')}
            >
              {typingHere && pendingQuestion && <WingmanTypingExchange question={pendingQuestion} />}
              {(viewSession ? viewSession.exchanges : exchanges).slice().reverse().map((exchange, i) => (
                <WingmanExchangeView
                  key={exchange.id}
                  exchange={exchange}
                  latest={i === 0}
                  optionsDisabled={interactionBlocked}
                  onOption={(prompt) => {
                    void (widgetsTab ? submitWidgets(prompt, workspace.changing, false)
                      : lightingTab ? submitLighting(prompt, lightingWorkspace.changing, false)
                      : send(prompt, 'chat'));
                  }}
                />
              ))}
              {(viewSession ? viewSession.hasMore && viewSession.loading : loadingOlder) && (
                <div className={styles.status} role="status">
                  <Spinner size={14} />
                  <span>{t('wingman.loadOlder')}</span>
                </div>
              )}
              {(viewSession ? viewSession.loading && viewSession.exchanges.length === 0 : loading) && <div className={styles.status}><Spinner size={16} /></div>}
              {(viewSession ? viewSession.failed : loadFailed) && <Notice tone="critical" role="alert">{t('wingman.error.load')}</Notice>}
              {!(viewSession ? viewSession.loading || viewSession.failed || viewSession.exchanges.length > 0 : loading || loadFailed || exchanges.length > 0) && !typingHere && (
                <EmptyState title={t('wingman.empty')} compact />
              )}
            </div>

            <div className={styles.composer} data-settings-aside>
              {ownAsk && busy && <Notice tone="info" role="status">{t('wingman.busy')}</Notice>}
              {ownAsk && asker.state === 'tooLong' && <Notice tone="warning" role="alert">{t('wingman.error.tooLong')}</Notice>}
              {ownAsk && asker.state === 'error' && !modelPending && <Notice tone="critical" role="alert">{t('search.ai.error')}</Notice>}
              {unavailable && status?.enabled === false && (
                <Notice tone="warning" role="status" actions={<Button size="sm" tone="accent" onClick={() => { void ensureEnabled(); }}>{t('wingman.turnOn')}</Button>}>
                  {t('wingman.off')}
                </Notice>
              )}
              {status?.enabled !== false && runtimeUnreachable && (
                <Notice tone="critical" role="alert" actions={<Button size="sm" onClick={() => setChoosing(true)}>{t('wingman.mode.change')}</Button>}>
                  {t('wingman.model.unreachable')}
                </Notice>
              )}
              {status?.enabled !== false && noticeKind !== null && (
                <WingmanModelNotice progress={localSetup?.progress ?? null} kind={noticeKind} />
              )}
              {cloudBlocked && <WingmanCloudGate unavailable={cloudBlocked} onOpenBilling={cloud.canOpenBilling ? onOpenBilling : undefined} onOpenSettings={onOpenSettings} />}
              {unavailable && status?.enabled !== false && !modelPending && !cloudBlocked && <Notice tone="warning" role="status">{t('wingman.unavailable')}</Notice>}
              {widgetsTab && widgetsBlocked === 'unsupported' && <Notice tone="info" role="status">{t('wingman.widgets.needsCloud')}</Notice>}
              {widgetsTab && widgetsBlocked === null && (
                <>
                  <div className={styles.target}>
                    <span>{workspace.changing ? t('wingman.widgets.create.changeTitle', { name: workspace.changing.name }) : t('wingman.widgets.create.title')}</span>
                  </div>
                  {!workspace.changing && !suggestionsSpent && (
                    <div className={styles.examples} role="group" aria-label={t('wingman.options')}>
                      {WIDGET_TEMPLATES.map(({ key }) => (
                        <Button key={key} size="sm" tone="accent" disabled={interactionBlocked} onClick={() => { void submitWidgets(t(`wingman.widgets.template.${key}.prompt`), null, false); }}>
                          {t(`wingman.widgets.template.${key}.title`)}
                        </Button>
                      ))}
                    </div>
                  )}
                </>
              )}
              {lightingTab && !inputLocked && (
                <>
                  <div className={styles.target}>
                    <span>{lightingWorkspace.changing ? t('wingman.lighting.create.changeTitle', { name: lightingWorkspace.changing.name }) : t('wingman.lighting.create.title')}</span>
                  </div>
                  {!lightingWorkspace.changing && !lightingSuggestionsSpent && (
                    <div className={styles.examples} role="group" aria-label={t('wingman.options')}>
                      {LIGHTING_TEMPLATES.map(({ key }) => (
                        <Button key={key} size="sm" tone="accent" disabled={interactionBlocked} onClick={() => { void submitLighting(t(`wingman.lighting.template.${key}.prompt`), null, false); }}>
                          {t(`wingman.lighting.template.${key}.title`)}
                        </Button>
                      ))}
                    </div>
                  )}
                </>
              )}
              {!(widgetsTab && widgetsBlocked === 'unsupported') && (
                <div className={styles.inputRow}>
                  <div className={styles.inputField} ref={inputWrapRef}>
                    <TextInput
                      value={draft}
                      placeholder={widgetsTab
                        ? t(workspace.changing ? 'wingman.widgets.create.changePlaceholder' : 'wingman.widgets.create.placeholder')
                        : lightingTab
                          ? t(lightingWorkspace.changing ? 'wingman.lighting.create.changePlaceholder' : 'wingman.lighting.create.placeholder')
                          : t('wingman.input.placeholder')}
                      ariaLabel={widgetsTab
                        ? t(workspace.changing ? 'wingman.widgets.create.changePlaceholder' : 'wingman.widgets.create.placeholder')
                        : lightingTab
                          ? t(lightingWorkspace.changing ? 'wingman.lighting.create.changePlaceholder' : 'wingman.lighting.create.placeholder')
                          : t('wingman.input.placeholder')}
                      disabled={inputLocked}
                      maxLength={widgetsTab ? widgetLimit : lightingTab ? lightingLimit : undefined}
                      onInput={(value) => { setLeftHome(true); editDraft(tab, value); if (asker.state === 'tooLong') asker.reset(); }}
                      onSubmit={(value) => { void (widgetsTab ? submitWidgets(value) : lightingTab ? submitLighting(value) : send()); }}
                    />
                  </div>
                  <Button
                    className={styles.sendButton}
                    tone="accent"
                    icon={working ? <Square size={14} /> : <Send size={14} />}
                    onClick={() => { void (working ? stop() : widgetsTab ? submitWidgets(draft) : lightingTab ? submitLighting(draft) : send()); }}
                    disabled={working ? stopping || !stopId : inputLocked || draft.trim() === ''}
                  >
                    {working ? t('wingman.input.stop') : t('wingman.input.send')}
                  </Button>
                </div>
              )}
            </div>
          </SettingsSection>
          </>
          )}
          </div>
          <div className={classNames(styles.side, drawerOpen && styles.sideOpen)}>
            {widgetsTab
              ? <WingmanWidgetsList
                  workspace={workspace}
                  onSelect={selectWidget}
                  onNew={startWidget}
                />
              : lightingTab
                ? <WingmanLightingList
                    workspace={lightingWorkspace}
                    gpuAvailable={gpuAvailable}
                    onSelect={selectLighting}
                    onNew={startEffect}
                  />
                : <WingmanHistoryPanel exchanges={exchanges} onNearEnd={() => { void loadOlder(); }} onSelect={scrollToExchange} />}
          </div>
        </div>
      )}

      {placing && (
        <InstallPlacementModal
          key={placing.widget.id}
          app={placing.widget}
          iconSrc={getMarketplaceListing(placing.widget.id)?.iconUrl ?? null}
          devices={devices}
          dashboardColumns={placing.dashboardColumns}
          onDone={() => setPlacing(null)}
        />
      )}
      <ConfirmModal
        open={confirmClear}
        title={t('wingman.clear.title')}
        message={t('wingman.clear.message')}
        confirmLabel={t('wingman.clear.button')}
        onConfirm={() => { void clearStream(); }}
        onCancel={() => setConfirmClear(false)}
      />
    </div>
  );
}
