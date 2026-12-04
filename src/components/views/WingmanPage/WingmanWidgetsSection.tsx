import { Check, Undo2 } from 'lucide-react';
import { Button } from '../../common/Button/Button';
import { Notice, NoticeHeadline, NoticeSecondary } from '../../common/Notice/Notice';
import { SettingRow } from '../../common/SettingRow/SettingRow';
import { useTranslation } from '../../../lib/i18n';
import { useToastSafe } from '../../common/Toast/Toast';
import { useWingmanWidgets } from '../../../hooks/useWingmanWidgets';
import type { WingmanWidget, WingmanWidgetGrant } from '../../../api/wingmanWidgets';
import { widgetsAwaitingApproval } from './wingmanWidgetLabels';

type Api = ReturnType<typeof useWingmanWidgets>;

interface AccessEntry { host: string; granted: boolean }

// Only internet hosts are approved: a widget runs every device action it declares.
function accessEntries(widget: WingmanWidget): AccessEntry[] {
  return [
    ...widget.pending.hosts.map(host => ({ host, granted: false })),
    ...widget.approved.hosts.map(host => ({ host, granted: true })),
  ];
}

// The exact entries on screen, so an entry added by a concurrent update stays pending until it is seen.
const shownPending = (widget: WingmanWidget): WingmanWidgetGrant => ({ hosts: widget.pending.hosts });

const grantFor = (entry: AccessEntry): WingmanWidgetGrant => ({ hosts: [entry.host] });

export function useFailureToast() {
  const { t } = useTranslation();
  const { push } = useToastSafe();
  return async (run: () => Promise<boolean>) => {
    if (!(await run())) push({ title: t('wingman.widgets.failed') });
  };
}

/** One widget's access rows: what it asked for, each entry approvable or revocable on its own. */
function AccessRows({ widget, api, guard }: { widget: WingmanWidget; api: Api; guard: ReturnType<typeof useFailureToast> }) {
  const { t } = useTranslation();
  return (
    <>
      {accessEntries(widget).map(entry => {
        return (
          <SettingRow
            key={entry.host}
            nested
            label={entry.host}
            description={t('wingman.widgets.kind.host')}
            state={{ label: t(entry.granted ? 'wingman.widgets.allowed' : 'wingman.widgets.waiting'), tone: entry.granted ? 'good' : 'warn' }}
          >
            {entry.granted ? (
              <Button size="sm" tone="ghost" icon={<Undo2 size={14} aria-hidden />} onClick={() => { void guard(() => api.revoke(widget.id, grantFor(entry))); }}>
                {t('wingman.widgets.revoke')}
              </Button>
            ) : (
              <Button size="sm" tone="accent" icon={<Check size={14} aria-hidden />} onClick={() => { void guard(() => api.approve(widget.id, grantFor(entry))); }}>
                {t('wingman.widgets.approve')}
              </Button>
            )}
          </SettingRow>
        );
      })}
    </>
  );
}

/** A widget's pending and approved access with its approve-all, shared by the widget list. */
export function WingmanWidgetAccess({ widget, api }: { widget: WingmanWidget; api: Api }) {
  const { t } = useTranslation();
  const guard = useFailureToast();
  const pendingCount = widget.pending.hosts.length;
  return (
    <>
      {widget.readsPcIdentity && (widget.pending.hosts.length > 0 || widget.approved.hosts.length > 0) && (
        <Notice tone="warning" role="status">{t('wingman.widgets.identityWarning')}</Notice>
      )}
      {pendingCount > 1 && (
        <SettingRow label={t('wingman.widgets.waiting')} nested>
          <Button size="sm" tone="accent" icon={<Check size={14} aria-hidden />} onClick={() => { void guard(() => api.approve(widget.id, shownPending(widget))); }}>
            {t('wingman.widgets.approveAll')}
          </Button>
        </SettingRow>
      )}
      <AccessRows widget={widget} api={api} guard={guard} />
    </>
  );
}

/** What a widget waits on, with the approve-all, shown where the widget is. */
export function WingmanWidgetApprovalNotice({ widget, api }: { widget: WingmanWidget; api: Api }) {
  const { t } = useTranslation();
  const guard = useFailureToast();
  if (widgetsAwaitingApproval([widget]).length === 0) return null;
  return (
    <Notice
      tone="warning"
      role="status"
      actions={<Button size="sm" tone="accent" onClick={() => { void guard(() => api.approve(widget.id, shownPending(widget))); }}>{t('wingman.widgets.approveAll')}</Button>}
    >
      <NoticeHeadline>{t('wingman.widgets.approvalTitle', { name: widget.name })}</NoticeHeadline>
      <NoticeSecondary>{widget.pending.hosts.join(', ')}</NoticeSecondary>
      {widget.readsPcIdentity && <NoticeSecondary>{t('wingman.widgets.identityWarning')}</NoticeSecondary>}
    </Notice>
  );
}
