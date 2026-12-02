import { useEffect, useReducer, useRef, useState } from 'react';
import { Pencil, Plus, Trash2, X } from 'lucide-react';
import { useTranslation } from '../../../lib/i18n';
import { useWingmanWidgets } from '../../../hooks/useWingmanWidgets';
import { useTopicCallback } from '../../../hooks/useMultiplexSocket';
import { APPS_CHANGED_TOPIC } from '../../../api/store';
import { reloadMarketplaceApps } from '../../../widgets/marketplaceRegistry';
import { createUuid } from '../../../lib/uuid';
import type { WingmanWidget } from '../../../api/wingmanWidgets';
import type { WingmanExchange } from '../../../api/wingman';
import type { PanelWidgetSize } from '../../../panel/types';
import { enqueuePlacement, pendingPlacements, subscribePlacements } from '../../../panel/engine/wingmanPlacementQueue';
import { MAX_ASK_CHARS } from './wingmanUtils';

// How long Add holds after a click, so a double click queues once but a request that never placed can be queued again.
const ADD_COOLDOWN_MS = 5000;
import { Button } from '../../common/Button/Button';
import { ConfirmModal } from '../../common/ConfirmModal/ConfirmModal';
import { EmptyState } from '../../common/EmptyState/EmptyState';
import { Notice } from '../../common/Notice/Notice';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { TextInput } from '../../common/TextInput/TextInput';
import { useToastSafe } from '../../common/Toast/Toast';
import { WingmanExchangeView, WingmanTypingExchange } from './WingmanExchangeView';
import { WingmanWidgetAccess, useFailureToast } from './WingmanWidgetsSection';
import { WingmanWidgetPreview } from './WingmanWidgetPreview';
import styles from './WingmanWidgetsTab.module.scss';

const EXAMPLES = ['cpu', 'weather', 'clock'] as const;

/** Why widgets cannot be made now: Wingman is off or unavailable, or the selected provider cannot write them. */
export type WidgetsBlocked = 'off' | 'unavailable' | 'unsupported';

interface WingmanWidgetsTabProps {
  blocked: WidgetsBlocked | null;
  /** An ask is running, so a new one waits. */
  working: boolean;
  /** The question Wingman is answering now, shown as the in-progress card. */
  pendingQuestion: string | null;
  /** Why the last ask did not go through, shown under the box. */
  notice: 'busy' | 'tooLong' | 'error' | null;
  /** The reply to the latest ask started here, with its options. */
  exchange: WingmanExchange | null;
  exchangeIsLatest: boolean;
  optionsDisabled: boolean;
  /** Resolves true once the ask was sent. */
  onAsk: (text: string) => Promise<boolean>;
  /** The create box text changed. */
  onDraftChange?: () => void;
}

const NOTICE_KEYS = { busy: 'wingman.busy', tooLong: 'wingman.error.tooLong', error: 'search.ai.error' } as const;

/** The local catalog of widgets Wingman made, with the box that asks for a new one. */
export function WingmanWidgetsTab({ blocked, working, pendingQuestion, notice, exchange, exchangeIsLatest, optionsDisabled, onAsk, onDraftChange }: WingmanWidgetsTabProps) {
  const { t } = useTranslation();
  const { push } = useToastSafe();
  const api = useWingmanWidgets(true);
  const guard = useFailureToast();
  const [draft, setDraft] = useState('');
  const [changing, setChanging] = useState<WingmanWidget | null>(null);
  const [deleting, setDeleting] = useState<WingmanWidget | null>(null);
  const createRef = useRef<HTMLDivElement>(null);
  const [queueRevision, refreshQueued] = useReducer((n: number) => n + 1, 0);
  useEffect(() => subscribePlacements(refreshQueued), []);
  useEffect(() => {
    const now = Date.now();
    const end = pendingPlacements().reduce((min, r) => (now - r.at < ADD_COOLDOWN_MS ? Math.min(min, r.at + ADD_COOLDOWN_MS) : min), Infinity);
    if (!Number.isFinite(end)) return;
    const timer = window.setTimeout(refreshQueued, Math.max(0, end - now));
    return () => window.clearTimeout(timer);
  }, [queueRevision]);
  // The fixed wording around the request is not the user's text, so it does not count against the ask limit.
  const queuedRecently = (appId: string) => pendingPlacements().some(r => r.appId === appId && Date.now() - r.at < ADD_COOLDOWN_MS);
  const templateLength = (changing ? t('wingman.widgets.askUpdate', { name: changing.name, id: changing.id, request: '' }) : t('wingman.widgets.askCreate', { request: '' })).length;
  const textLimit = Math.max(1, MAX_ASK_CHARS - templateLength);
  // Existing text is not trimmed by maxLength when the wording gets longer (Change), so it is cut here.
  useEffect(() => { setDraft((d) => (d.length > textLimit ? d.slice(0, textLimit) : d)); }, [textLimit]);

  // Nothing else on this page watches the registry, so a created or changed widget would keep a stale or empty preview.
  useEffect(() => { void reloadMarketplaceApps(); }, []);
  useTopicCallback(APPS_CHANGED_TOPIC, true, () => { void reloadMarketplaceApps(); });

  const submit = async (request: string, asUpdate = changing) => {
    const text = request.trim();
    if (!text || working || blocked !== null) return;
    const prompt = asUpdate
      ? t('wingman.widgets.askUpdate', { name: asUpdate.name, id: asUpdate.id, request: text })
      : t('wingman.widgets.askCreate', { request: text });
    if (await onAsk(prompt)) {
      setDraft('');
      setChanging(null);
    }
  };

  const addToDashboard = (widget: WingmanWidget) => {
    enqueuePlacement({ requestId: createUuid(), appId: widget.id, size: widget.defaultSize });
    push({ title: t('wingman.widgets.addQueued', { name: widget.name }) });
  };

  const startChange = (widget: WingmanWidget) => {
    setChanging(widget);
    createRef.current?.querySelector('input')?.focus();
  };

  return (
    <div className={styles.tab}>
      <SettingsSection title={changing ? t('wingman.widgets.create.changeTitle', { name: changing.name }) : t('wingman.widgets.create.title')}>
        <div className={styles.create} ref={createRef}>
          {blocked === null ? (
            <>
              <div className={styles.inputRow}>
                <div className={styles.inputField}>
                  <TextInput
                    value={draft}
                    placeholder={changing ? t('wingman.widgets.create.changePlaceholder') : t('wingman.widgets.create.placeholder')}
                    ariaLabel={changing ? t('wingman.widgets.create.changeTitle', { name: changing.name }) : t('wingman.widgets.create.title')}
                    disabled={working}
                    maxLength={textLimit}
                    onInput={(value) => { setDraft(value); onDraftChange?.(); }}
                    onSubmit={(value) => { void submit(value); }}
                  />
                </div>
                {changing && (
                  <Button icon={<X size={14} aria-hidden />} onClick={() => setChanging(null)}>{t('confirm.cancel')}</Button>
                )}
                <Button tone="accent" disabled={working || draft.trim() === ''} onClick={() => { void submit(draft); }}>{t('wingman.widgets.create.button')}</Button>
              </div>
              {!changing && (
                <div className={styles.examples} role="group" aria-label={t('wingman.options')}>
                  {EXAMPLES.map(key => (
                    <Button key={key} size="lg" tone="accent" block disabled={working} onClick={() => { void submit(t(`wingman.widgets.example.${key}`), null); }}>
                      {t(`wingman.widgets.example.${key}`)}
                    </Button>
                  ))}
                </div>
              )}
            </>
          ) : (
            <Notice tone={blocked === 'unsupported' ? 'info' : 'warning'} role="status">
              {t(blocked === 'unsupported' ? 'wingman.widgets.needsCloud' : blocked === 'off' ? 'wingman.off' : 'wingman.unavailable')}
            </Notice>
          )}
          {notice && <Notice tone={notice === 'busy' ? 'info' : notice === 'tooLong' ? 'warning' : 'critical'} role={notice === 'error' ? 'alert' : 'status'}>{t(NOTICE_KEYS[notice])}</Notice>}
          {pendingQuestion && <WingmanTypingExchange question={pendingQuestion} />}
          {!pendingQuestion && exchange && (
            <WingmanExchangeView
              exchange={exchange}
              latest={exchangeIsLatest}
              optionsDisabled={optionsDisabled}
              onOption={(prompt) => { void onAsk(prompt); }}
            />
          )}
        </div>
      </SettingsSection>

      <SettingsSection title={t('wingman.widgets.catalog.title')} description={t('wingman.widgets.description')}>
        {api.widgets.length === 0 ? (
          <EmptyState title={t('wingman.widgets.empty')} compact />
        ) : (
          <div className={styles.grid}>
            {api.widgets.map(widget => (
              <article key={widget.id} className={styles.card} data-widget-id={widget.id}>
                <div className={styles.preview}>
                  <WingmanWidgetPreview appId={widget.id} size={widget.defaultSize as PanelWidgetSize} label={widget.name} />
                </div>
                <h3 className={styles.name}>{widget.name}</h3>
                {widget.description && <p className={styles.description}>{widget.description}</p>}
                <WingmanWidgetAccess widget={widget} api={api} />
                <div className={styles.actions}>
                  <Button size="sm" tone="accent" icon={<Plus size={14} aria-hidden />} disabled={queuedRecently(widget.id)} onClick={() => addToDashboard(widget)}>{t('wingman.widgets.add')}</Button>
                  <Button size="sm" icon={<Pencil size={14} aria-hidden />} disabled={blocked !== null || working} onClick={() => startChange(widget)}>{t('wingman.widgets.change')}</Button>
                  <Button size="sm" tone="danger" icon={<Trash2 size={14} aria-hidden />} onClick={() => setDeleting(widget)}>{t('wingman.widgets.delete')}</Button>
                </div>
              </article>
            ))}
          </div>
        )}
      </SettingsSection>

      <ConfirmModal
        open={deleting !== null}
        title={t('wingman.widgets.deleteTitle', { name: deleting?.name ?? '' })}
        message={t('wingman.widgets.deleteMessage')}
        confirmLabel={t('wingman.widgets.delete')}
        onConfirm={() => {
          const target = deleting;
          setDeleting(null);
          if (target) void guard(() => api.remove(target.id));
        }}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}
