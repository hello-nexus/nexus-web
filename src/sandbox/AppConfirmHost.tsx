import { useEffect, useState, useSyncExternalStore } from 'react';
import { useTranslation } from '../lib/i18n';
import { ConfirmModal } from '../components/common/ConfirmModal/ConfirmModal';
import { fetchService } from '../api/service';
import { answerConfirm, currentConfirm, subscribeConfirm, type ConfirmQuestion } from './appConfirm';

// A key the user is still pressing when the dialog opens must not answer it.
const ARM_DELAY_MS = 500;
const MAX_SHOWN_CHARS = 200;

type Translate = (key: string, params?: Record<string, string | number>) => string;

const POWER_ACTIONS = ['lock', 'sleep', 'shutdown', 'restart', 'logout'] as const;
// Ending the session is what the user cannot take back, so it is the red button.
const IRREVERSIBLE = new Set<string>(['shutdown', 'restart', 'logout', 'sleep']);

function text(value: unknown): string {
  const s = typeof value === 'string' ? value : '';
  return s.length > MAX_SHOWN_CHARS ? `${s.slice(0, MAX_SHOWN_CHARS)}...` : s;
}

/** The exact action the user is asked to allow, in words. */
export function describeConfirm(q: ConfirmQuestion, t: Translate, shortcutName?: string): string {
  switch (q.action) {
    case 'system.power': {
      const kind = typeof q.args.action === 'string' && (POWER_ACTIONS as readonly string[]).includes(q.args.action) ? q.args.action : null;
      return kind ? t(`sdk.confirm.power.${kind}`) : t('sdk.confirm.unknown', { action: q.action });
    }
    case 'system.launchShortcut': return t('sdk.confirm.launchShortcut', { name: shortcutName || text(q.args.id) });
    case 'system.launch': return t('sdk.confirm.launch', { target: text(q.args.target) });
    case 'system.sendKeys': return t('sdk.confirm.sendKeys', { keys: text(q.args.keys) });
    case 'system.sendText': return t('sdk.confirm.sendText', { text: text(q.args.text) });
    default: return t('sdk.confirm.unknown', { action: q.action });
  }
}

/** The one place the user answers an app's request to act on their PC. Mounted once, in the dashboard. */
export function AppConfirmHost() {
  const { t } = useTranslation();
  const question = useSyncExternalStore(subscribeConfirm, currentConfirm);
  const [armed, setArmed] = useState(false);
  const [shortcutName, setShortcutName] = useState<string | undefined>(undefined);

  useEffect(() => {
    setArmed(false);
    setShortcutName(undefined);
    if (!question) return;
    const arm = setTimeout(() => setArmed(true), ARM_DELAY_MS);
    let alive = true;
    if (question.action === 'system.launchShortcut' && typeof question.args.id === 'string') {
      const id = question.args.id;
      void fetchService<{ shortcuts: { id: string; name: string }[] }>('/shortcuts').then((res) => {
        const name = res?.shortcuts.find((s) => s.id === id)?.name;
        if (alive && name) setShortcutName(name);
      });
    }
    return () => { alive = false; clearTimeout(arm); };
  }, [question]);

  if (!question) return null;
  const power = question.action === 'system.power' && typeof question.args.action === 'string' ? question.args.action : '';
  return (
    <ConfirmModal
      open
      title={t('sdk.confirm.title', { app: question.appName })}
      message={t('sdk.confirm.intro', { app: question.appName })}
      bullets={[describeConfirm(question, t, shortcutName)]}
      confirmLabel={t('sdk.confirm.allow')}
      destructive={IRREVERSIBLE.has(power)}
      confirmDisabled={!armed}
      onConfirm={() => answerConfirm(true)}
      onCancel={() => answerConfirm(false)}
    />
  );
}
