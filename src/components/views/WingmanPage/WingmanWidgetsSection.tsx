import { Check } from 'lucide-react';
import { Button } from '../../common/Button/Button';
import { Notice, NoticeHeadline, NoticeSecondary } from '../../common/Notice/Notice';
import { SettingRow } from '../../common/SettingRow/SettingRow';
import { useTranslation } from '../../../lib/i18n';
import { useToastSafe } from '../../common/Toast/Toast';
import { useWingmanWidgets } from '../../../hooks/useWingmanWidgets';
import type { WingmanWidget, WingmanWidgetGrant } from '../../../api/wingmanWidgets';
import { widgetsAwaitingApproval } from './wingmanWidgetLabels';

type Api = ReturnType<typeof useWingmanWidgets>;

// The exact entries on screen, so an entry added by a concurrent update stays pending until it is seen.
const shownPending = (widget: WingmanWidget): WingmanWidgetGrant => ({ hosts: widget.pending.hosts });

export function useFailureToast() {
  const { t } = useTranslation();
  const { push } = useToastSafe();
  return async (run: () => Promise<boolean>) => {
    if (!(await run())) push({ title: t('wingman.widgets.failed') });
  };
}

/** The internet hosts a widget still waits on, each approvable on its own. An approved host leaves the list: only internet hosts are approved, a widget runs every device action it declares. */
function AccessRows({ widget, api, guard }: { widget: WingmanWidget; api: Api; guard: ReturnType<typeof useFailureToast> }) {
  const { t } = useTranslation();
  return (
    <>
      {widget.pending.hosts.map(host => (
        <SettingRow key={host} nested label={host} description={t('wingman.widgets.kind.host')}>
          <Button size="sm" tone="accent" icon={<Check size={14} aria-hidden />} onClick={() => { void guard(() => api.approve(widget.id, { hosts: [host] })); }}>
            {t('wingman.widgets.approve')}
          </Button>
        </SettingRow>
      ))}
    </>
  );
}

/** A widget's pending access with its approve-all, shared by the widget list. */
export function WingmanWidgetAccess({ widget, api }: { widget: WingmanWidget; api: Api }) {
  const { t } = useTranslation();
  const guard = useFailureToast();
  const pendingCount = widget.pending.hosts.length;
  return (
    <>
      {widget.readsPcIdentity && pendingCount > 0 && (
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
