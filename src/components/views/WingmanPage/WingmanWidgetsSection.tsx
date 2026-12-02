import { Check, Undo2 } from 'lucide-react';
import { Button } from '../../common/Button/Button';
import { Notice, NoticeHeadline, NoticeSecondary } from '../../common/Notice/Notice';
import { SettingRow } from '../../common/SettingRow/SettingRow';
import { useTranslation } from '../../../lib/i18n';
import { useToastSafe } from '../../common/Toast/Toast';
import { useWingmanWidgets } from '../../../hooks/useWingmanWidgets';
import type { WingmanWidget, WingmanWidgetGrant } from '../../../api/wingmanWidgets';
import { actionLabel, widgetsAwaitingApproval } from './wingmanWidgetLabels';

type Api = ReturnType<typeof useWingmanWidgets>;

interface AccessEntry { kind: 'host' | 'action'; value: string; granted: boolean }

function accessEntries(widget: WingmanWidget): AccessEntry[] {
  const entries: AccessEntry[] = [];
  for (const [list, granted] of [[widget.pending, false], [widget.approved, true]] as const) {
    for (const value of list.hosts) entries.push({ kind: 'host', value, granted });
    for (const value of list.actions) entries.push({ kind: 'action', value, granted });
  }
  return entries;
}

// The exact entries on screen, so an entry added by a concurrent update stays pending until it is seen.
const shownPending = (widget: WingmanWidget): WingmanWidgetGrant => ({ hosts: widget.pending.hosts, actions: widget.pending.actions });

const grantFor = (entry: AccessEntry): WingmanWidgetGrant =>
  entry.kind === 'host' ? { hosts: [entry.value] } : { actions: [entry.value] };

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
        const label = entry.kind === 'host' ? entry.value : actionLabel(t, entry.value);
        const kindLabel = t(entry.kind === 'host' ? 'wingman.widgets.kind.host' : 'wingman.widgets.kind.action');
        return (
          <SettingRow
            key={`${entry.kind}:${entry.value}`}
            nested
            label={label}
            description={kindLabel}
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

/** A widget's pending and approved access with its approve-all, shared by the catalog card. */
export function WingmanWidgetAccess({ widget, api }: { widget: WingmanWidget; api: Api }) {
  const { t } = useTranslation();
  const guard = useFailureToast();
  const pendingCount = widget.pending.hosts.length + widget.pending.actions.length;
  return (
    <>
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

/** Approval cards for the Wingman stream: only widgets with something waiting. */
export function WingmanWidgetApprovals({ enabled }: { enabled: boolean }) {
  const { t } = useTranslation();
  const api = useWingmanWidgets(enabled);
  const guard = useFailureToast();
  const waiting = widgetsAwaitingApproval(api.widgets);
  if (waiting.length === 0) return null;
  return (
    <>
      {waiting.map(widget => (
        <Notice
          key={widget.id}
          tone="warning"
          role="status"
          actions={<Button size="sm" tone="accent" onClick={() => { void guard(() => api.approve(widget.id, shownPending(widget))); }}>{t('wingman.widgets.approveAll')}</Button>}
        >
          <NoticeHeadline>{t('wingman.widgets.approvalTitle', { name: widget.name })}</NoticeHeadline>
          <NoticeSecondary>{[...widget.pending.hosts, ...widget.pending.actions.map(a => actionLabel(t, a))].join(', ')}</NoticeSecondary>
        </Notice>
      ))}
    </>
  );
}
