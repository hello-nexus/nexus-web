import { useRef, useState } from 'react';
import { Pencil, Plus, Trash2, X } from 'lucide-react';
import { useTranslation } from '../../../lib/i18n';
import { useWingmanWidgets } from '../../../hooks/useWingmanWidgets';
import { createUuid } from '../../../lib/uuid';
import type { WingmanWidget } from '../../../api/wingmanWidgets';
import type { PanelWidgetSize } from '../../../panel/types';
import { enqueuePlacement } from '../../../panel/engine/wingmanPlacementQueue';
import { Button } from '../../common/Button/Button';
import { ConfirmModal } from '../../common/ConfirmModal/ConfirmModal';
import { EmptyState } from '../../common/EmptyState/EmptyState';
import { Notice } from '../../common/Notice/Notice';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { TextInput } from '../../common/TextInput/TextInput';
import { useToastSafe } from '../../common/Toast/Toast';
import { WingmanTypingExchange } from './WingmanExchangeView';
import { WingmanWidgetAccess, useFailureToast } from './WingmanWidgetsSection';
import { WingmanWidgetPreview } from './WingmanWidgetPreview';
import styles from './WingmanWidgetsTab.module.scss';

const EXAMPLES = ['cpu', 'weather', 'clock'] as const;

interface WingmanWidgetsTabProps {
  /** Wingman Cloud is the selected, usable provider; only it can write widgets. */
  canAuthor: boolean;
  /** An ask is running, so a new one waits. */
  working: boolean;
  /** The question Wingman is answering now, shown as the in-progress card. */
  pendingQuestion: string | null;
  onAsk: (text: string) => void;
}

/** The local catalog of widgets Wingman made, with the box that asks for a new one. */
export function WingmanWidgetsTab({ canAuthor, working, pendingQuestion, onAsk }: WingmanWidgetsTabProps) {
  const { t } = useTranslation();
  const { push } = useToastSafe();
  const api = useWingmanWidgets(true);
  const guard = useFailureToast();
  const [draft, setDraft] = useState('');
  const [changing, setChanging] = useState<WingmanWidget | null>(null);
  const [deleting, setDeleting] = useState<WingmanWidget | null>(null);
  const createRef = useRef<HTMLDivElement>(null);

  const submit = (request: string) => {
    const text = request.trim();
    if (!text || working || !canAuthor) return;
    onAsk(changing ? t('wingman.widgets.askUpdate', { name: changing.name, request: text }) : t('wingman.widgets.askCreate', { request: text }));
    setDraft('');
    setChanging(null);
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
          {canAuthor ? (
            <>
              <div className={styles.inputRow}>
                <div className={styles.inputField}>
                  <TextInput
                    value={draft}
                    placeholder={changing ? t('wingman.widgets.create.changePlaceholder') : t('wingman.widgets.create.placeholder')}
                    ariaLabel={changing ? t('wingman.widgets.create.changeTitle', { name: changing.name }) : t('wingman.widgets.create.title')}
                    disabled={working}
                    onInput={setDraft}
                    onSubmit={submit}
                  />
                </div>
                {changing && (
                  <Button icon={<X size={14} aria-hidden />} onClick={() => setChanging(null)}>{t('confirm.cancel')}</Button>
                )}
                <Button tone="accent" disabled={working || draft.trim() === ''} onClick={() => submit(draft)}>{t('wingman.widgets.create.button')}</Button>
              </div>
              {!changing && (
                <div className={styles.examples} role="group" aria-label={t('wingman.options')}>
                  {EXAMPLES.map(key => (
                    <Button key={key} size="lg" tone="accent" block disabled={working} onClick={() => submit(t(`wingman.widgets.example.${key}`))}>
                      {t(`wingman.widgets.example.${key}`)}
                    </Button>
                  ))}
                </div>
              )}
            </>
          ) : (
            <Notice tone="info" role="status">{t('wingman.widgets.needsCloud')}</Notice>
          )}
          {pendingQuestion && <WingmanTypingExchange question={pendingQuestion} />}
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
                  <Button size="sm" tone="accent" icon={<Plus size={14} aria-hidden />} onClick={() => addToDashboard(widget)}>{t('wingman.widgets.add')}</Button>
                  <Button size="sm" icon={<Pencil size={14} aria-hidden />} disabled={!canAuthor} onClick={() => startChange(widget)}>{t('wingman.widgets.change')}</Button>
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
