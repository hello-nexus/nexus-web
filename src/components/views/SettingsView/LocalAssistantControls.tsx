import { useEffect, useRef, useState } from 'react';
import { Box, Brain, Server } from 'lucide-react';
import { Button } from '../../common/Button/Button';
import { SettingRow, SettingToggle, type SettingState } from '../../common/SettingRow/SettingRow';
import { ConfirmModal } from '../../common/ConfirmModal/ConfirmModal';
import { Badge } from '../../common/Badge/Badge';
import { UsageBar } from '../../common/UsageBar/UsageBar';
import {
  fetchAssistantStatus, installRuntime, removeRuntime, setUseSystemOllama,
  pullModel, removeModel, selectModel,
  type AiAssistantStatus, type AiAssistantProgressFrame,
} from '../../../api/aiIntegration';
import { useTopic } from '../../../hooks/useMultiplexSocket';
import { useTranslation } from '../../../lib/i18n';
import { formatBytes } from '../DiagnosticsView/diagnosticsHelpers';
import { DEFAULT_NUMBER_FORMAT, type NumberFormat } from '../../../lib/units';
import { isAssistantTransient, progressPercent } from './assistantProgress';
import styles from './SettingsView.module.scss';

interface LocalAssistantControlsProps {
  /** Fetches status and subscribes to live progress only while true. */
  enabled: boolean;
  serviceOnline: boolean;
  numberFormat?: NumberFormat;
  /** Reports whether an installed model is selected and the runtime is up. */
  onReadyChange?: (ready: boolean) => void;
  /** Where the setup stands: runtime still to get, model still to pick, or done. */
  onStageChange?: (stage: 'runtime' | 'model' | 'ready') => void;
}

/**
 * The local (Ollama) assistant rows: runtime download and removal, system
 * Ollama opt-in, and the model catalog with pull, select and remove. Rendered
 * by Settings > Wingman and by the Wingman onboarding card, so both behave and
 * look the same.
 */
export function LocalAssistantControls({ enabled: assistantEnabled, serviceOnline, numberFormat = DEFAULT_NUMBER_FORMAT, onReadyChange, onStageChange }: LocalAssistantControlsProps) {
  const { t } = useTranslation();
  // ── Local AI assistant ──
  const [assistant, setAssistant] = useState<AiAssistantStatus | null>(null);
  const [assistantMutating, setAssistantMutating] = useState(false);
  const [removeRuntimeConfirmOpen, setRemoveRuntimeConfirmOpen] = useState(false);
  const [removeModelConfirmId, setRemoveModelConfirmId] = useState<string | null>(null);
  const [assistantActionError, setAssistantActionError] = useState(false);
  const wasTransientRef = useRef(false);

  const assistantProgress = useTopic<AiAssistantProgressFrame>('aiAssistant', assistantEnabled);

  useEffect(() => {
    if (!assistantEnabled) { setAssistant(null); return; }
    let cancelled = false;
    fetchAssistantStatus().then(data => { if (!cancelled) setAssistant(data); });
    return () => { cancelled = true; };
  }, [assistantEnabled]);

  // Mirrors useBenchmark's "refetch the canonical resource once the push
  // signals terminal" idiom: the WS frame carries only runtimeState/
  // downloadProgress/pull, not the installedModels/activeModel/busy fields a
  // just-finished install or pull actually changed - pull those over REST the
  // moment the live frame stops being transient.
  useEffect(() => {
    if (!assistantProgress) return;
    const transient = isAssistantTransient(assistantProgress.runtimeState, assistantProgress.pull);
    if (wasTransientRef.current && !transient) {
      fetchAssistantStatus().then(data => { if (data) setAssistant(data); });
    }
    wasTransientRef.current = transient;
  }, [assistantProgress]);

  // A single in-flight guard for every assistant mutation: the service enforces
  // single-flight runtime/model operations itself, so the client only needs to
  // stop a second click from firing while one request is outstanding. Each
  // mutation route's response shape is not pinned by the contract, so apply it
  // when present and otherwise fall back to a fresh GET to reconcile state.
  const runAssistantMutation = async (request: () => Promise<AiAssistantStatus | null>) => {
    if (assistantMutating) return;
    setAssistantMutating(true);
    setAssistantActionError(false);
    try {
      const resp = await request();
      setAssistant(resp ?? await fetchAssistantStatus());
      // A null response means the request itself failed - the section
      // still reconciles to the server's actual state above, but a silent
      // failure would leave the user unsure whether their click did
      // anything at all.
      if (resp === null) setAssistantActionError(true);
    } finally {
      setAssistantMutating(false);
    }
  };

  const doInstallRuntime = () => void runAssistantMutation(installRuntime);

  const doSetUseSystemOllama = (enabled: boolean) => void runAssistantMutation(() => setUseSystemOllama(enabled));

  const doRemoveRuntime = async () => {
    await runAssistantMutation(removeRuntime);
    setRemoveRuntimeConfirmOpen(false);
  };

  const doPullModel = (modelId: string) => void runAssistantMutation(() => pullModel(modelId));

  const doRemoveModel = async (modelId: string) => {
    await runAssistantMutation(() => removeModel(modelId));
    setRemoveModelConfirmId(null);
  };

  const doSelectModel = (modelId: string) => void runAssistantMutation(() => selectModel(modelId));

  // The WS frame only wins the display while it reports something genuinely
  // in flight (a download/start/pull) - once it settles, the last REST
  // snapshot is authoritative. Otherwise a stale cached frame (useTopic
  // seeds from a module-level last-frame cache that outlives this section
  // remounting) would keep overriding a REST-only mutation's result: install
  // the runtime (WS ends on 'installed'), later remove it (REST confirms
  // 'notInstalled') - without this guard the row would keep reading the
  // stale 'installed' frame forever, since no new WS push follows a plain
  // removal.
  const wsTransient = assistantProgress !== null
    && isAssistantTransient(assistantProgress.runtimeState, assistantProgress.pull);
  const runtimeState = wsTransient && assistantProgress
    ? assistantProgress.runtimeState
    : assistant?.runtimeState ?? assistantProgress?.runtimeState ?? 'notInstalled';
  const downloadProgress = wsTransient && assistantProgress
    ? assistantProgress.downloadProgress
    : assistant?.downloadProgress ?? null;
  // Same wsTransient guard as runtimeState/downloadProgress above: the
  // service clears the pull field to null/absent on both success and
  // failure, so a genuinely terminal frame already stops wsTransient (and
  // therefore this) from holding it. The assistant.busy check is what lets a
  // MISSED terminal frame converge instead of wedging forever - it is kept
  // fresh by the fallback poll below, so once the REST snapshot no longer
  // reports a pulling-model op the row un-wedges even if the cached WS frame
  // itself never updated. Kind string must match the service BusyKind constant.
  const wsPull = wsTransient && assistantProgress?.pull && assistantProgress.pull.status !== 'success'
    && assistant?.busy?.kind === 'pullingModel'
    ? assistantProgress.pull
    : null;
  const restPull = assistant?.busy?.kind === 'pullingModel' && assistant.pull && assistant.pull.status !== 'success'
    ? assistant.pull
    : null;
  const activePull = wsPull ?? restPull;
  const assistantBusy = assistantMutating || assistant?.busy != null;

  // Fallback poll: a missed WS reconnect (the multiplex socket resubscribes
  // on every reconnect, but a frame can still be lost in the gap) must not
  // leave the section stuck showing "Downloading..." forever. Mirrors
  // useBenchmark's interval fallback alongside its WS subscription.
  // A REST-reported busy op (e.g. a model pull with no WS frame yet) is
  // transient too, so the poll converges even when the socket delivers
  // nothing - otherwise a pull leaves the row disabled until remount.
  const transientNow = isAssistantTransient(runtimeState, activePull) || assistant?.busy != null;
  useEffect(() => {
    if (!assistantEnabled || !transientNow) return;
    const id = setInterval(() => {
      fetchAssistantStatus().then(data => { if (data) setAssistant(data); });
    }, 1000);
    return () => clearInterval(id);
  }, [assistantEnabled, transientNow]);

  // The row's state chip is the one-word state; the sentence cases (a system
  // Ollama in use, download progress) stay as text beside it. A system Ollama
  // that has since errored out must still surface as an error, not linger on
  // "using the system installation".
  const usingSystemOllama = !!assistant?.systemOllamaDetected && runtimeState !== 'error';
  const runtimeChip = (): SettingState => {
    if (runtimeState === 'error') return { label: t('settings.ai.assistant.runtime.status.error'), tone: 'warn' };
    if (usingSystemOllama) return { label: t('settings.ai.assistant.runtime.status.running'), tone: 'good' };
    if (runtimeState === 'downloading') return { label: t('settings.ai.assistant.runtime.status.downloading'), tone: 'accent' };
    if (runtimeState === 'running' || runtimeState === 'installed') {
      return { label: t(`settings.ai.assistant.runtime.status.${runtimeState}`), tone: 'good' };
    }
    return { label: t('settings.ai.assistant.runtime.status.notInstalled'), tone: 'neutral' };
  };
  const runtimeStatusText = (): string | null => {
    if (usingSystemOllama) {
      return t('settings.ai.assistant.runtime.status.systemDetected');
    }
    if (runtimeState === 'downloading' && downloadProgress && downloadProgress.total > 0) {
      return t('settings.ai.assistant.progress.downloading', {
        percent: String(progressPercent(downloadProgress.received, downloadProgress.total)),
        size: formatBytes(downloadProgress.total, numberFormat),
      });
    }
    if (installingRuntime) return t('settings.ai.assistant.progress.installing');
    return null;
  };

  const installingRuntime = assistant?.busy?.kind === 'installingRuntime' || runtimeState === 'downloading';
  const pullingModelId = assistant?.busy?.kind === 'pullingModel' ? assistant.busy.model ?? null : null;

  const modelPullText = (modelId: string): string | null => {
    if (!activePull || activePull.model !== modelId) {
      if (assistant?.busy?.kind === 'installingRuntime' && assistant.busy.model === modelId) return t('settings.ai.assistant.progress.queued');
      return pullingModelId === modelId ? t('settings.ai.assistant.progress.starting') : null;
    }
    if (activePull.total > 0) {
      return t('settings.ai.assistant.progress.downloading', {
        percent: String(progressPercent(activePull.received, activePull.total)),
        size: formatBytes(activePull.total, numberFormat),
      });
    }
    return activePull.status;
  };

  const modelReady = assistant !== null
    && (runtimeState === 'running' || runtimeState === 'installed')
    && assistant.activeModel !== ''
    && assistant.installedModels.some(m => m.id === assistant.activeModel);
  useEffect(() => { onReadyChange?.(modelReady); }, [modelReady, onReadyChange]);
  const runtimeUp = runtimeState === 'running' || runtimeState === 'installed';
  const stage: 'runtime' | 'model' | 'ready' = modelReady ? 'ready' : runtimeUp ? 'model' : 'runtime';
  useEffect(() => { onStageChange?.(stage); }, [stage, onStageChange]);

  if (assistant === null) return null;

  const sysState = assistant.systemOllamaState;
  const systemNote = sysState === 'notFound' ? t('settings.ai.assistant.runtime.useSystem.notFound')
    : sysState === 'adopted' ? t('settings.ai.assistant.runtime.useSystem.found')
    : sysState === undefined && assistant.useSystemOllama
      ? (assistant.systemOllamaDetected ? t('settings.ai.assistant.runtime.useSystem.found') : t('settings.ai.assistant.runtime.useSystem.notFound'))
      : null;

  return (
    <>
          <SettingRow
            label={t('settings.ai.assistant.runtime.label')}
            icon={<Box />}
            iconLeading="subtle"
            description={t('settings.ai.assistant.runtime.description')}
            state={runtimeChip()}
          >
            <div className={styles.runtimeControl}>
              {runtimeStatusText() !== null && (
                <span className={styles.runtimeStatus}>{runtimeStatusText()}</span>
              )}
              {installingRuntime && (
                <div className={styles.progressTrack}>
                  <UsageBar value={downloadProgress && downloadProgress.total > 0 ? downloadProgress.received / downloadProgress.total : 0} />
                </div>
              )}
              {/* 'error' offers both: retry the install, or clear
                  whatever is on disk and start over. */}
              {!assistant.systemOllamaDetected && (runtimeState === 'notInstalled' || runtimeState === 'error') && (
                <Button
                  type="button"
                  tone="accent"
                  size="sm"
                  onClick={doInstallRuntime}
                  disabled={!serviceOnline || assistantBusy}
                >
                  {t('settings.ai.assistant.runtime.download')}
                </Button>
              )}
              {!assistant.systemOllamaDetected
                && (runtimeState === 'installed' || runtimeState === 'running' || runtimeState === 'error') && (
                <Button
                  type="button"
                  tone="danger"
                  size="sm"
                  onClick={() => setRemoveRuntimeConfirmOpen(true)}
                  disabled={!serviceOnline || assistantBusy}
                >
                  {t('settings.ai.assistant.runtime.remove')}
                </Button>
              )}
            </div>
          </SettingRow>
          <SettingToggle
            label={t('settings.ai.assistant.runtime.useSystem.label')}
            icon={<Server />}
            iconLeading="subtle"
            description={t('settings.ai.assistant.runtime.useSystem.description')}
            checked={assistant.useSystemOllama}
            onChange={doSetUseSystemOllama}
            disabled={!serviceOnline || assistantBusy}
          />
          {systemNote && <p className={styles.note} role="status">{systemNote}</p>}
          {assistant.lastError && <p className={styles.note} role="alert">{t('settings.ai.assistant.error', { reason: assistant.lastError })}</p>}
          {assistantActionError && <p className={styles.note}>{t('settings.ai.assistant.actionError')}</p>}

          <SettingRow
            label={t('settings.ai.assistant.model.label')}
            icon={<Brain />}
            iconLeading="subtle"
            description={t('settings.ai.assistant.model.description')}
            align="start"
          >
            <div className={styles.modelList}>
              {assistant.pullError && <p className={styles.note} role="alert">{t('settings.ai.assistant.pullError', { reason: assistant.pullError })}</p>}
              {assistant.catalog.map(model => {
                const installedModel = assistant.installedModels.find(m => m.id === model.id);
                const isInstalled = installedModel !== undefined;
                const isActive = assistant.activeModel === model.id;
                const pullText = modelPullText(model.id);
                const isPulling = pullText !== null;
                return (
                  <div key={model.id} className={styles.modelRow}>
                    <div className={styles.modelInfo}>
                      <span className={styles.modelLabel}>
                        {model.label}
                        {model.recommended && (
                          <Badge label={t('settings.ai.assistant.model.recommended')} color="var(--accent)" />
                        )}
                        {isActive && (
                          <Badge label={t('settings.ai.assistant.model.active')} color="var(--good)" />
                        )}
                      </span>
                      <span className={styles.modelMeta}>
                        {formatBytes(model.downloadBytes, numberFormat)} - {model.ramHint}
                      </span>
                      {isPulling && (
                        <div className={styles.modelProgress}>
                          <div className={styles.progressTrack}>
                            <UsageBar value={activePull ? progressPercent(activePull.received, activePull.total) / 100 : 0} />
                          </div>
                          <span className={styles.modelProgressLabel}>{pullText}</span>
                        </div>
                      )}
                    </div>
                    {!isPulling && (
                      <div className={styles.modelActions}>
                        {!isInstalled && (
                          <Button
                            type="button"
                            tone="accent"
                            size="sm"
                            onClick={() => doPullModel(model.id)}
                            disabled={!serviceOnline || assistantBusy}
                            aria-label={t('settings.ai.assistant.model.downloadAria', { model: model.label })}
                          >
                            {t('settings.ai.assistant.model.download')}
                          </Button>
                        )}
                        {isInstalled && !isActive && (
                          <Button
                            type="button"
                            tone="neutral"
                            size="sm"
                            onClick={() => doSelectModel(model.id)}
                            disabled={!serviceOnline || assistantBusy}
                            aria-label={t('settings.ai.assistant.model.useAria', { model: model.label })}
                          >
                            {t('settings.ai.assistant.model.use')}
                          </Button>
                        )}
                        {isInstalled && (
                          <Button
                            type="button"
                            tone="danger"
                            size="sm"
                            onClick={() => setRemoveModelConfirmId(model.id)}
                            disabled={!serviceOnline || assistantBusy}
                            aria-label={t('settings.ai.assistant.model.removeAria', { model: model.label })}
                          >
                            {t('settings.ai.assistant.model.remove')}
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </SettingRow>

    <ConfirmModal
      open={removeRuntimeConfirmOpen}
      title={t('settings.ai.assistant.runtime.removeConfirmTitle')}
      message={t('settings.ai.assistant.runtime.removeConfirmMessage')}
      confirmLabel={t('settings.ai.assistant.runtime.removeConfirmButton')}
      confirmDisabled={assistantMutating}
      destructive
      onConfirm={doRemoveRuntime}
      onCancel={() => setRemoveRuntimeConfirmOpen(false)}
    />

    <ConfirmModal
      open={removeModelConfirmId !== null}
      title={t('settings.ai.assistant.model.removeConfirmTitle')}
      message={t('settings.ai.assistant.model.removeConfirmMessage')}
      confirmLabel={t('settings.ai.assistant.model.removeConfirmButton')}
      confirmDisabled={assistantMutating}
      destructive
      onConfirm={() => { if (removeModelConfirmId) void doRemoveModel(removeModelConfirmId); }}
      onCancel={() => setRemoveModelConfirmId(null)}
    />
    </>
  );
}
