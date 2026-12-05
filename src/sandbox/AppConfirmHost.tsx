import { useEffect, useState, useSyncExternalStore } from 'react';
import { useTranslation } from '../lib/i18n';
import { ConfirmModal } from '../components/common/ConfirmModal/ConfirmModal';
import { Checkbox } from '../components/common/Checkbox/Checkbox';
import { fetchService } from '../api/service';
import { answerConfirm, currentConfirm, subscribeConfirm, type ConfirmQuestion } from './appConfirm';
import styles from './AppConfirmHost.module.scss';

// A key the user is still pressing when the dialog opens must not answer it.
const ARM_DELAY_MS = 500;
const MAX_NAME_CHARS = 40;

type Translate = (key: string, params?: Record<string, string | number>) => string;

const POWER_ACTIONS = ['lock', 'sleep', 'shutdown', 'restart', 'logout'] as const;
// Shutdown, restart and logout end the session and lose unsaved work; sleep suspends whatever is running, so it is red too.
const IRREVERSIBLE = new Set<string>(['shutdown', 'restart', 'logout', 'sleep']);

// Control, format and default-ignorable characters, line and paragraph separators, and every space but the plain one (braille blank included).
const HIDDEN_ALL = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]|(?! )\p{Zs}/gu;
// The glyphs visible() draws for CR, LF and TAB, so the app's own copies of them are spelled out instead of passing for the real thing.
const HIDDEN_AND_MARKERS = new RegExp(`${HIDDEN_ALL.source}|[\u240D\u21B5\u21E5]`, 'gu');

/** The app's own text as the dialog shows it: whole, with line breaks and tabs drawn and invisible characters spelled out. */
export function visible(value: unknown): string {
  const s = typeof value === 'string' ? value : '';
  return s.replace(HIDDEN_AND_MARKERS, (ch) => {
    if (ch === '\n') return '↵\n';
    if (ch === '\r') return '␍';
    if (ch === '\t') return '⇥';
    return `‹U+${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}›`;
  });
}

/** The app's name made safe to sit in the title: no invisible or control characters, one line, capped. */
export function safeAppName(name: string): string {
  const clean = name.replace(HIDDEN_ALL, ' ').replace(/\s+/g, ' ').trim();
  const chars = Array.from(clean);
  return chars.length > MAX_NAME_CHARS ? `${chars.slice(0, MAX_NAME_CHARS).join('').trimEnd()}...` : clean;
}

/** The exact action the user is asked to allow, in words. Nothing is shortened. */
export function describeConfirm(q: ConfirmQuestion, t: Translate, shortcutName?: string): string {
  switch (q.action) {
    case 'system.power': {
      const kind = typeof q.args.action === 'string' && (POWER_ACTIONS as readonly string[]).includes(q.args.action) ? q.args.action : null;
      return kind ? t(`sdk.confirm.power.${kind}`) : t('sdk.confirm.unknown', { action: visible(q.action) });
    }
    case 'system.launchShortcut': return t('sdk.confirm.launchShortcut', { name: shortcutName || visible(q.args.id) });
    case 'system.launch': return t('sdk.confirm.launch', { target: visible(q.args.target) });
    case 'system.sendKeys': return t('sdk.confirm.sendKeys', { keys: visible(q.args.keys) });
    case 'system.sendText': return t('sdk.confirm.sendText', { text: visible(q.args.text) });
    default: return t('sdk.confirm.unknown', { action: visible(q.action) });
  }
}

/** The one place the user answers an app's request to act on their PC. Mounted once, in the dashboard. */
export function AppConfirmHost() {
  const { t } = useTranslation();
  const question = useSyncExternalStore(subscribeConfirm, currentConfirm);
  const [armed, setArmed] = useState(false);
  const [always, setAlways] = useState(false);
  const [shortcutName, setShortcutName] = useState<string | undefined>(undefined);

  useEffect(() => {
    setArmed(false);
    setAlways(false);
    setShortcutName(undefined);
    if (!question) return;
    const arm = setTimeout(() => setArmed(true), ARM_DELAY_MS);
    let alive = true;
    if (question.action === 'system.launchShortcut' && typeof question.args.id === 'string') {
      const id = question.args.id;
      void fetchService<{ shortcuts: { id: string; name: string }[] }>('/shortcuts').then((res) => {
        const name = res?.shortcuts.find((s) => s.id === id)?.name;
        if (alive && name) setShortcutName(safeAppName(name));
      });
    }
    return () => { alive = false; clearTimeout(arm); };
  }, [question]);

  if (!question) return null;
  const app = safeAppName(question.appName) || question.appId;
  const power = question.action === 'system.power' && typeof question.args.action === 'string' ? question.args.action : '';
  return (
    <ConfirmModal
      open
      title={t('sdk.confirm.title', { app })}
      message={t('sdk.confirm.intro', { app })}
      confirmLabel={t('sdk.confirm.allow')}
      destructive={IRREVERSIBLE.has(power)}
      confirmDisabled={!armed}
      noEnterConfirm
      onConfirm={() => answerConfirm(true, always)}
      onCancel={() => answerConfirm(false)}
    >
      <pre className={styles.payload}>{describeConfirm(question, t, shortcutName)}</pre>
      <p className={styles.origin}>{t('sdk.confirm.appId', { id: question.appId })}</p>
      {question.rememberable && <Checkbox checked={always} onChange={setAlways} label={t('sdk.confirm.always', { app })} />}
    </ConfirmModal>
  );
}
