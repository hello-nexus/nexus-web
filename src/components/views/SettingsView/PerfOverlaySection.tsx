import { useCallback, useEffect, useRef, useState } from 'react';
import { EyeOff, Keyboard, ListChecks, Monitor, MoveDiagonal, PictureInPicture2, RectangleHorizontal, Scaling, Timer } from 'lucide-react';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { SettingRow, SettingSelect, SettingSlider, SettingToggle } from '../../common/SettingRow/SettingRow';
import { Badge } from '../../common/Badge/Badge';
import { Notice } from '../../common/Notice/Notice';
import { ChipGroup } from '../../common/ChipGroup/ChipGroup';
import { MonitorActivity } from '../../icons/monitorActivityIcon';
import { fetchPerfOverlay, patchPerfOverlay, type PerfOverlayPatch, type PerfOverlayState } from '../../../api/perfOverlay';
import { fetchDisplayTopology, type TopologyDisplay } from '../../../api/displays';
import { usePerfOverlayPreview } from '../../../hooks/usePerfOverlayPreview';
import { useTranslation } from '../../../lib/i18n';
import { formatCombo } from '../../../panel/widgets/deck/hotkeyCombo';
import {
  PERF_OVERLAY_CORNERS,
  PERF_OVERLAY_INTERVALS,
  PERF_OVERLAY_METRICS,
  PERF_OVERLAY_SCALE,
  PERF_OVERLAY_SHORTCUT,
  PERF_OVERLAY_SHOW,
} from './perfOverlayMetrics';

const POLL_MS = 4000;

/** Native in-game stats overlay (Windows only, drawn by the overlay helper). Every change applies at once. */
export function PerfOverlaySection({ serviceOnline, platform }: { serviceOnline: boolean; platform: string }) {
  const { t } = useTranslation();
  const [state, setState] = useState<PerfOverlayState | null>(null);
  const [displays, setDisplays] = useState<TopologyDisplay[]>([]);
  // Reads must not overwrite an edit that is still on its way to the service.
  const writesRef = useRef(0);
  const draggingRef = useRef(false);
  const isWindows = platform === 'windows';
  const supported = isWindows && state?.supported === true;
  const enabled = supported && state?.enabled === true;

  const read = useCallback(async () => {
    if (document.hidden || writesRef.current > 0 || draggingRef.current) return;
    const next = await fetchPerfOverlay().catch(() => null);
    if (next && writesRef.current === 0 && !draggingRef.current) setState(next);
  }, []);

  useEffect(() => {
    if (!serviceOnline || !isWindows) return;
    void read();
  }, [serviceOnline, isWindows, read]);

  useEffect(() => {
    if (!enabled || !serviceOnline) return;
    const timer = window.setInterval(() => { void read(); }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [enabled, serviceOnline, read]);

  useEffect(() => {
    if (!enabled || !serviceOnline) return;
    let cancelled = false;
    void fetchDisplayTopology()
      .then(topo => { if (!cancelled && topo) setDisplays(topo.displays); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [enabled, serviceOnline]);

  usePerfOverlayPreview(enabled && serviceOnline);

  const apply = useCallback(async (patch: PerfOverlayPatch) => {
    setState(prev => (prev ? { ...prev, ...patch } : prev));
    writesRef.current += 1;
    try {
      const next = await patchPerfOverlay(patch);
      if (next) setState(next);
    } catch {
      // The next read restores the service's value.
    } finally {
      writesRef.current -= 1;
    }
    if (writesRef.current === 0) void read();
  }, [read]);

  if (!supported || !state) return null;

  const shortcut = formatCombo(PERF_OVERLAY_SHORTCUT, 'windows', t);
  const disabled = !serviceOnline;
  const activeMetrics = new Set<string>(PERF_OVERLAY_METRICS.filter(m => state[m.key]).map(m => m.key));

  const displayOptions = [{ value: '', label: t('settings.perfOverlay.display.auto') }];
  for (const d of displays) {
    const name = d.number > 0 ? `${d.number}. ${d.name}` : d.name;
    displayOptions.push({ value: d.id, label: d.isPrimary ? t('settings.perfOverlay.display.primary', { name }) : name });
  }
  if (state.displayId && !displays.some(d => d.id === state.displayId)) {
    displayOptions.push({ value: state.displayId, label: t('settings.perfOverlay.display.missing') });
  }

  return (
    <SettingsSection title={t('settings.perfOverlay.title')}>
      <SettingToggle
        label={t('settings.perfOverlay.master.label')}
        description={t('settings.perfOverlay.master.description')}
        icon={<MonitorActivity />}
        iconLeading="subtle"
        anchorId="set-perf-overlay"
        checked={state.enabled}
        onChange={v => { void apply({ enabled: v }); }}
        disabled={disabled}
      />
      {state.enabled && (
        <>
          <SettingSelect
            label={t('settings.perfOverlay.show.label')}
            icon={<PictureInPicture2 />}
            iconLeading="subtle"
            value={state.show}
            options={PERF_OVERLAY_SHOW.map(o => ({ value: o.value, label: t(o.labelKey) }))}
            onChange={v => {
              const show = PERF_OVERLAY_SHOW.find(o => o.value === v)?.value;
              if (show) void apply({ show });
            }}
            disabled={disabled}
          />
          <SettingSelect
            label={t('settings.perfOverlay.position.label')}
            icon={<MoveDiagonal />}
            iconLeading="subtle"
            value={state.corner}
            options={PERF_OVERLAY_CORNERS.map(c => ({ value: c.value, label: t(c.labelKey) }))}
            onChange={v => {
              const corner = PERF_OVERLAY_CORNERS.find(c => c.value === v)?.value;
              if (corner) void apply({ corner });
            }}
            disabled={disabled}
          />
          <SettingSelect
            label={t('settings.perfOverlay.display.label')}
            description={t('settings.perfOverlay.display.description')}
            icon={<Monitor />}
            iconLeading="subtle"
            value={state.displayId}
            options={displayOptions}
            onChange={v => { void apply({ displayId: v }); }}
            disabled={disabled}
          />
          <SettingSlider
            label={t('settings.perfOverlay.size.label')}
            icon={<Scaling />}
            iconLeading="subtle"
            ariaLabel={t('settings.perfOverlay.size.label')}
            min={PERF_OVERLAY_SCALE.min}
            max={PERF_OVERLAY_SCALE.max}
            step={PERF_OVERLAY_SCALE.step}
            editable
            trackFill
            value={state.scalePercent}
            formatValue={v => `${v}%`}
            onChange={v => {
              draggingRef.current = true;
              setState(prev => (prev ? { ...prev, scalePercent: v } : prev));
            }}
            onCommit={v => {
              draggingRef.current = false;
              void apply({ scalePercent: v });
            }}
            disabled={disabled}
          />
          <SettingRow
            label={t('settings.perfOverlay.metrics.label')}
            icon={<ListChecks />}
            iconLeading="subtle"
            disabled={disabled}
          >
            <ChipGroup
              multiSelect
              ariaLabel={t('settings.perfOverlay.metrics.label')}
              options={PERF_OVERLAY_METRICS.map(m => ({
                key: m.key,
                label: t(m.labelKey),
                disabled,
                ...(m.descriptionKey ? { tooltip: t(m.descriptionKey) } : {}),
              }))}
              activeKeys={activeMetrics}
              onToggleKey={key => {
                const metric = PERF_OVERLAY_METRICS.find(m => m.key === key);
                if (metric) void apply({ [metric.key]: !state[metric.key] });
              }}
            />
          </SettingRow>
          <SettingToggle
            label={t('settings.perfOverlay.plate.label')}
            description={t('settings.perfOverlay.plate.description')}
            icon={<RectangleHorizontal />}
            iconLeading="subtle"
            checked={state.plate}
            onChange={v => { void apply({ plate: v }); }}
            disabled={disabled}
          />
          {state.captureExclusionSupported && (
            <SettingToggle
              label={t('settings.perfOverlay.hideFromCapture.label')}
              description={t('settings.perfOverlay.hideFromCapture.description')}
              icon={<EyeOff />}
              iconLeading="subtle"
              checked={state.hideFromCapture}
              onChange={v => { void apply({ hideFromCapture: v }); }}
              disabled={disabled}
            />
          )}
          <SettingSelect
            label={t('settings.perfOverlay.interval.label')}
            icon={<Timer />}
            iconLeading="subtle"
            value={String(state.intervalMs)}
            options={PERF_OVERLAY_INTERVALS.map(ms => ({ value: String(ms), label: t('settings.perfOverlay.interval.option', { ms }) }))}
            onChange={v => {
              const intervalMs = PERF_OVERLAY_INTERVALS.find(ms => String(ms) === v);
              if (intervalMs) void apply({ intervalMs });
            }}
            disabled={disabled}
          />
          <SettingRow
            label={t('settings.perfOverlay.shortcut.label')}
            description={t('settings.perfOverlay.shortcut.description')}
            icon={<Keyboard />}
            iconLeading="subtle"
          >
            <Badge label={shortcut} />
          </SettingRow>
          {state.hidden && (
            <div data-settings-aside="true">
              <Notice tone="info" role="status">{t('settings.perfOverlay.shortcut.hidden', { shortcut })}</Notice>
            </div>
          )}
          {state.hotkeyStatus === 'in-use' && (
            <div data-settings-aside="true">
              <Notice tone="warning" role="status">{t('settings.perfOverlay.shortcut.inUse')}</Notice>
            </div>
          )}
          {state.hotkeyStatus === 'failed' && (
            <div data-settings-aside="true">
              <Notice tone="warning" role="status">{t('settings.perfOverlay.shortcut.failed')}</Notice>
            </div>
          )}
        </>
      )}
    </SettingsSection>
  );
}
