import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from '../../../lib/i18n';
import { useTopicCallback } from '../../../hooks/useMultiplexSocket';
import { useUnitPrefs } from '../../../hooks/useUiSettings';
import { formatTemperatureCelsius } from '../DiagnosticsView/temperatureHelpers';
import { ConfirmModal } from '../../common/ConfirmModal/ConfirmModal';
import { answerWingmanConfirm, fetchWingmanConfirm, WINGMAN_CONFIRM_TOPIC, type WingmanConfirm } from '../../../api/wingman';

// A key the user is still pressing when the prompt opens must not answer it.
const ARM_DELAY_MS = 500;

const isEndProcess = (c: WingmanConfirm) => c.kind === undefined || c.kind === 'end-process';
const isThermalGuardOff = (c: WingmanConfirm) => c.kind === 'thermal-guard-off';
const isThermalGuardLimit = (c: WingmanConfirm) => c.kind === 'thermal-guard-limit' && Number.isFinite(c.fromC) && Number.isFinite(c.toC);
const isKnown = (c: WingmanConfirm) => isEndProcess(c) || isThermalGuardOff(c) || isThermalGuardLimit(c);

/** Memory as a localized quantity: gigabytes from 1024 MB up, else megabytes. */
export function formatMemory(mb: number, language?: string): string {
  const big = mb >= 1024;
  return new Intl.NumberFormat(language, { style: 'unit', unit: big ? 'gigabyte' : 'megabyte', unitDisplay: 'short', maximumFractionDigits: big ? 1 : 0 })
    .format(big ? mb / 1024 : mb);
}

export const formatCpu = (percent: number, language?: string): string =>
  new Intl.NumberFormat(language, { maximumFractionDigits: 1, minimumFractionDigits: 1 }).format(percent);

/** The one place the user answers Wingman's request to act on their PC. Mounted once, in the dashboard. The service holds the tool call until the answer arrives or the prompt times out as declined. */
export function WingmanConfirmHost({ enabled }: { enabled: boolean }) {
  const { t, language } = useTranslation();
  const { monitoringTempUnit, numberFormat } = useUnitPrefs();
  const [confirm, setConfirm] = useState<WingmanConfirm | null>(null);
  const [armed, setArmed] = useState(false);
  const latest = useRef(0);

  // Prompts the user already answered: a read that was in flight at the time must not bring one back.
  const answered = useRef(new Set<string>());

  const refresh = useCallback(() => {
    const seq = ++latest.current;
    void fetchWingmanConfirm().then((next) => {
      // Only the newest read counts, and a failed read (undefined) says nothing about an open prompt.
      if (seq !== latest.current || next === undefined) return;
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
    setArmed(false);
    if (!id) return;
    const arm = setTimeout(() => setArmed(true), ARM_DELAY_MS);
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
  if (isThermalGuardOff(confirm)) {
    return (
      <ConfirmModal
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
