import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from '../../../lib/i18n';
import { useTopicCallback } from '../../../hooks/useMultiplexSocket';
import { useUnitPrefs } from '../../../hooks/useUiSettings';
import { formatTemperatureCelsius } from '../DiagnosticsView/temperatureHelpers';
import { ConfirmModal } from '../../common/ConfirmModal/ConfirmModal';
import { answerWingmanConfirm, fetchWingmanConfirm, WINGMAN_CONFIRM_TOPIC, type WingmanConfirm } from '../../../api/wingman';

// The closed set of `wingman-action` codes this build can describe; anything else is left to time out.
const HA_COMMANDS = { 'ha.turnOn': 'haTurnOn', 'ha.turnOff': 'haTurnOff', 'ha.run': 'haRun', 'ha.press': 'haPress', 'ha.close': 'haClose', 'ha.stop': 'haStop', 'ha.lock': 'haLock', 'ha.control': 'haControl' } as const;
const ACTION_CODES: ReadonlySet<string> = new Set(['widget.delete', 'obs.streaming', 'obs.recording', 'health.alertsOff', 'startup.off', 'updates.change', 'guard.endFullSpeed', ...Object.keys(HA_COMMANDS)]);

// Health alerts the service can name, each with the label the Settings page already uses.
const HEALTH_ALERT_LABELS: Readonly<Record<string, string>> = {
  notifications: 'settings.diagnosticsNotifications.health.label',
  highTemp: 'wingman.confirm.alert.highTemp',
  storageHealth: 'diagnostics.notify.storage',
  cooling: 'diagnostics.notify.cooling',
  memoryTest: 'diagnostics.notify.memoryTest',
  systemDevices: 'diagnostics.notify.systemDevices',
  gpuThrottle: 'diagnostics.notify.gpuThrottle',
};
const UPDATE_VALUE_LABELS: Readonly<Record<string, string>> = {
  notify: 'settings.updates.mode.notify',
  download: 'settings.updates.mode.download',
  always: 'settings.updates.mode.always',
  production: 'settings.updates.channel.production',
  beta: 'settings.updates.channel.beta',
};
const own = <T,>(map: Readonly<Record<string, T>>, key: string | undefined): T | undefined => (key !== undefined && Object.hasOwn(map, key) ? map[key] : undefined);

// Direction controls can reorder the text around a name, so they never reach the screen.
const BIDI_CONTROLS = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

/** A target as plain text: a string only, trimmed; anything else, or nothing left, is absent. */
export const targetText = (c: WingmanConfirm): string | undefined => {
  if (typeof c.target !== 'string') return undefined;
  const cleaned = c.target.replace(BIDI_CONTROLS, '').trim();
  return cleaned === '' ? undefined : cleaned;
};

/** Text from outside Nexus goes inside our own quote marks, so a quote of its own must not be able to close them. */
export const plainTarget = (target: string): string => target.replace(BIDI_CONTROLS, '').replace(/["\u201C\u201D\u201E\u00AB\u00BB\u300C\u300D]/g, "'");

// A key the user is still pressing when the prompt opens must not answer it.
const ARM_DELAY_MS = 500;

// The service's JSON is untrusted input to a component that sits outside the error boundary: every field is checked for its type before use.
const isEndProcess = (c: WingmanConfirm) => (c.kind === undefined || c.kind === 'end-process')
  && typeof c.name === 'string' && typeof c.displayName === 'string' && Number.isFinite(c.memoryMb) && Number.isFinite(c.cpuPercent);
const isThermalGuardOff = (c: WingmanConfirm) => c.kind === 'thermal-guard-off';
const isThermalGuardLimit = (c: WingmanConfirm) => c.kind === 'thermal-guard-limit' && Number.isFinite(c.fromC) && Number.isFinite(c.toC);
const isWingmanAction = (c: WingmanConfirm) => c.kind === 'wingman-action' && typeof c.action === 'string' && ACTION_CODES.has(c.action);
const isKnown = (c: WingmanConfirm) => c !== null && typeof c === 'object' && typeof c.id === 'string' && c.id !== '' && (isEndProcess(c) || isThermalGuardOff(c) || isThermalGuardLimit(c) || isWingmanAction(c));

/** Memory as a localized quantity: gigabytes from 1024 MB up, else megabytes. */
export function formatMemory(mb: number, language?: string): string {
  const big = mb >= 1024;
  return new Intl.NumberFormat(language, { style: 'unit', unit: big ? 'gigabyte' : 'megabyte', unitDisplay: 'short', maximumFractionDigits: big ? 1 : 0 })
    .format(big ? mb / 1024 : mb);
}

export const formatCpu = (percent: number, language?: string): string =>
  new Intl.NumberFormat(language, { maximumFractionDigits: 1, minimumFractionDigits: 1 }).format(percent);

type T = (key: string, params?: Record<string, string | number>) => string;

/** The question for one known action code. `target` is untrusted: it only ever fills a quoted slot as text. */
export function wingmanActionTitle(c: WingmanConfirm, t: T): string | null {
  const raw = targetText(c);
  const target = raw === undefined ? undefined : plainTarget(raw);
  switch (c.action) {
    case 'widget.delete':
      return target ? t('wingman.widgets.deleteTitle', { name: target }) : null;
    case 'obs.streaming':
    case 'obs.recording': {
      const base = c.action === 'obs.streaming' ? 'wingman.confirm.obsStreaming' : 'wingman.confirm.obsRecording';
      return t(`${base}.${raw === 'start' ? 'start' : raw === 'stop' ? 'stop' : 'any'}`);
    }
    case 'health.alertsOff': {
      const label = own(HEALTH_ALERT_LABELS, raw);
      return label ? t('wingman.confirm.healthAlertsOff.title', { alert: t(label) }) : t('wingman.confirm.healthAlertsOff.any');
    }
    case 'startup.off':
      return t('wingman.confirm.startupOff.title');
    case 'updates.change': {
      const label = own(UPDATE_VALUE_LABELS, raw);
      return label ? t('wingman.confirm.updatesChange.title', { value: t(label) }) : t('wingman.confirm.updatesChange.any');
    }
    case 'guard.endFullSpeed':
      return t('wingman.confirm.guardEndFullSpeed.title', { feature: t('cooling.guard.label') });
    default: {
      // A code outside the closed set has no question; the caller never shows it.
      const key = own(HA_COMMANDS, c.action);
      if (!key) return null;
      return target ? t(`wingman.confirm.${key}.title`, { target }) : t(`wingman.confirm.${key}.any`);
    }
  }
}

/** The one place the user answers Wingman's request to act on their PC. Mounted once, in the dashboard. The service holds the tool call until the answer arrives or the prompt times out as declined. */
export function WingmanConfirmHost({ enabled }: { enabled: boolean }) {
  const { t, language } = useTranslation();
  const { monitoringTempUnit, numberFormat } = useUnitPrefs();
  const [confirm, setConfirm] = useState<WingmanConfirm | null>(null);
  const [armedId, setArmedId] = useState<string | null>(null);
  const latest = useRef(0);

  // Prompts the user already answered: a read that was in flight at the time must not bring one back.
  const answered = useRef(new Set<string>());

  const refresh = useCallback(() => {
    const seq = ++latest.current;
    void fetchWingmanConfirm().then((next) => {
      // Only the newest read counts, and a failed read (undefined) says nothing about an open prompt.
      if (seq !== latest.current || next === undefined) return;
      if (next !== null && typeof next !== 'object') return;
      // A kind this build cannot describe is neither shown nor answered: another window may know it, and the service times it out as declined.
      const open = next && isKnown(next) && !answered.current.has(next.id) ? next : null;
      setConfirm((cur) => (cur?.id === open?.id ? cur : open));
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (enabled) {
      refresh();
    } else {
      latest.current += 1;
      setConfirm(null);
    }
  }, [enabled, refresh]);
  useTopicCallback(WINGMAN_CONFIRM_TOPIC, enabled, refresh);

  // A frame lost while the socket was down is not replayed: look again when the window comes back.
  useEffect(() => {
    if (!enabled) return;
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', refresh);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', refresh);
    };
  }, [enabled, refresh]);

  const id = confirm?.id ?? null;
  useEffect(() => {
    setArmedId(null);
    if (!id) return;
    const arm = setTimeout(() => setArmedId(id), ARM_DELAY_MS);
    return () => clearTimeout(arm);
  }, [id]);

  const answer = (approve: boolean) => {
    if (!confirm) return;
    const done = confirm.id;
    answered.current.add(done);
    latest.current += 1;
    setConfirm(null);
    // A refused answer means the prompt already closed on the service; look again either way.
    void answerWingmanConfirm(done, approve).catch(() => false).then(refresh);
  };

  if (!confirm) return null;
  // A button is live only for the prompt whose delay has run: a swap to another prompt starts disarmed.
  const armed = armedId === confirm.id;
  if (isWingmanAction(confirm)) {
    const title = wingmanActionTitle(confirm, t);
    if (title === null) return null;
    const deleting = confirm.action === 'widget.delete';
    const turnOff = confirm.action === 'health.alertsOff' || confirm.action === 'startup.off';
    return (
      <ConfirmModal
        key={confirm.id}
        open
        title={title}
        message={t(deleting ? 'wingman.widgets.deleteMessage' : 'wingman.confirm.action.message')}
        confirmLabel={t(deleting ? 'wingman.widgets.delete' : turnOff ? 'wingman.confirm.thermalGuardOff.end' : 'wingman.confirm.action.allow')}
        confirmDisabled={!armed}
        noEnterConfirm
        onConfirm={() => answer(true)}
        onCancel={() => answer(false)}
      />
    );
  }
  if (isThermalGuardOff(confirm)) {
    return (
      <ConfirmModal
        key={confirm.id}
        open
        title={t('wingman.confirm.thermalGuardOff.title', { feature: t('cooling.guard.label') })}
        message={t('wingman.confirm.thermalGuardOff.message', { feature: t('cooling.guard.label'), page: t('settings.title') })}
        confirmLabel={t('wingman.confirm.thermalGuardOff.end')}
        confirmDisabled={!armed}
        noEnterConfirm
        onConfirm={() => answer(true)}
        onCancel={() => answer(false)}
      />
    );
  }
  if (isThermalGuardLimit(confirm)) {
    const to = formatTemperatureCelsius(confirm.toC!, monitoringTempUnit, numberFormat);
    return (
      <ConfirmModal
        key={confirm.id}
        open
        title={t('wingman.confirm.thermalGuardLimit.title', { feature: t('cooling.guard.label'), to })}
        message={t('wingman.confirm.thermalGuardLimit.message', { feature: t('cooling.guard.label'), from: formatTemperatureCelsius(confirm.fromC!, monitoringTempUnit, numberFormat), to, page: t('settings.title') })}
        confirmLabel={t('wingman.confirm.thermalGuardLimit.end')}
        confirmDisabled={!armed}
        noEnterConfirm
        onConfirm={() => answer(true)}
        onCancel={() => answer(false)}
      />
    );
  }
  const same = confirm.displayName === confirm.name;
  return (
    <ConfirmModal
      key={confirm.id}
      open
      title={t('wingman.confirm.title', { app: confirm.displayName })}
      message={t(same ? 'wingman.confirm.message' : 'wingman.confirm.messageNamed', {
        app: confirm.displayName,
        process: confirm.name,
        memory: formatMemory(confirm.memoryMb, language),
        cpu: formatCpu(confirm.cpuPercent, language),
      })}
      note={t('wingman.confirm.note')}
      // eslint-disable-next-line i18next/no-literal-string -- enum tone value, not user-facing text
      noteTone="warning"
      confirmLabel={t('wingman.confirm.end')}
      confirmDisabled={!armed}
      noEnterConfirm
      onConfirm={() => answer(true)}
      onCancel={() => answer(false)}
    />
  );
}
