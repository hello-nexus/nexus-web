import { useMemo, type ReactNode } from 'react';
import { Ban, CheckCheck } from 'lucide-react';
import { Button } from '../../../../components/common/Button/Button';
import { Notice } from '../../../../components/common/Notice/Notice';
import { CollapsibleSection } from '../../../../components/common/CollapsibleSection/CollapsibleSection';
import { usePersistentState } from '../../../../hooks/usePersistentState';
import { useTranslation } from '../../../../lib/i18n';
import { type FanChannel } from '../../../../api/cooling';
import { missingSourceCurveIds } from '../../../../types/cooling';
import { EffectEditor } from '../../lighting/effecteditor/EffectEditor';
import { CurveCard } from '../page/CurveEditor';
import { hazardMessages, isManagedCurve } from '../page/guardUtils';
import { CurveSelector } from '../page/CurveSelector';
import { usePanelImmersiveShortWide } from '../../common/PanelImmersiveContext';
import { fanDeviceGroupName } from '../page/deviceGroupName';
import { FanCard } from '../page/FanCard';
import type { CoolingImmersiveController } from './useCoolingImmersive';
import pageStyles from '../CoolingPage.module.scss';
import styles from './CoolingImmersiveEditor.module.scss';

// Fits the graph on a short, wide page, the curve options scrolling below it.
const SHORT_WIDE_GRAPH_H = 110;

// Swapped in for the editor's mutating callbacks on a curve the thermal guard manages.
const noopCurveEdit = () => {};

/**
 * Immersive cell 2 (the fill cell): the lighting immersive's tabbed editor
 * shell, carrying Devices (the fan list with its collapsible hub groups) and
 * Curves (the selector chips over the graph and the selected curve's options).
 * Drops the desktop-only concerns: wire layer, drag reorder, calibration flow.
 */
export function CoolingImmersiveEditor({ cooling }: { cooling: CoolingImmersiveController }) {
  const { t } = useTranslation();

  return (
    <EffectEditor
      ariaLabel={t('cooling.title')}
      devices={<FansSection cooling={cooling} />}
      optionsLabel={t('cooling.label.curves')}
      options={<CurvesSection cooling={cooling} />}
    />
  );
}

/** Curves tab: the selector chips on top, then the graph and its options. */
function CurvesSection({ cooling }: {
  cooling: CoolingImmersiveController;
}) {
  const { t } = useTranslation();
  const { curves, sources, fanStates, selectedCurveId } = cooling;

  // Number of connected fans bound to each curve, shown under its selector chip.
  const curveFanCounts = useMemo(() => {
    const live = new Set(cooling.channels.map(c => c.id));
    const m = new Map<string, number>();
    for (const [fanId, fs] of Object.entries(fanStates)) {
      if (fs.curveId && live.has(fanId)) m.set(fs.curveId, (m.get(fs.curveId) ?? 0) + 1);
    }
    return m;
  }, [fanStates, cooling.channels]);

  const selectedCurve = useMemo(
    () => curves.find(c => c.id === selectedCurveId) ?? curves[0] ?? null,
    [curves, selectedCurveId],
  );

  const missingIds = useMemo(() => missingSourceCurveIds(curves, sources), [curves, sources]);
  const managed = isManagedCurve(selectedCurve?.id);
  const shortWide = usePanelImmersiveShortWide();

  // Fans the selected curve drives; a Sync curve may not follow its own output.
  const syncExcludedIds = useMemo(
    () => cooling.channels.filter(c => fanStates[c.id]?.curveId === selectedCurve?.id).map(c => c.id),
    [cooling.channels, fanStates, selectedCurve],
  );

  return (
    <div className={styles.curveCol}>
      {/* A sibling, not CurveCard's children: the card renders those under its graph. */}
      <CurveSelector
        curves={curves}
        selectedCurveId={selectedCurve?.id ?? null}
        curveFanCounts={curveFanCounts}
        missingSourceCurveIds={missingIds}
        onSelect={cooling.selectCurve}
        onAdd={cooling.addCurve}
      />
      {selectedCurve ? (
        <>
          {managed && <span className={pageStyles.curveEditorHint}>{t('cooling.guard.managedCurve')}</span>}
          <CurveCard
            key={selectedCurve.id}
            readOnly={managed}
            curve={selectedCurve}
            allCurves={curves}
            sources={sources}
            channels={cooling.channels}
            syncExcludedIds={syncExcludedIds}
            onChange={managed ? noopCurveEdit : cooling.saveCurve}
            onDelete={managed ? noopCurveEdit : () => cooling.deleteCurve(selectedCurve.id)}
            onResetPreset={selectedCurve.preset && !managed ? () => cooling.resetPresetCurve(selectedCurve.preset!) : undefined}
            graphHeight={shortWide ? SHORT_WIDE_GRAPH_H : undefined}
          />
        </>
      ) : (
        <p className={styles.empty}>{t('cooling.curves.empty')}</p>
      )}
    </div>
  );
}

function FansSection({ cooling }: {
  cooling: CoolingImmersiveController;
}) {
  const { t } = useTranslation();
  const { curves, sources, fanStates, hubModes, calibrating, selectedCurveId, selectedFanIds } = cooling;
  const missingIds = useMemo(() => missingSourceCurveIds(curves, sources), [curves, sources]);

  // Only the fans this tab actually lists, so select-all cannot reach a card
  // the panel hides.
  const selectableIds = useMemo(() => {
    const listed = new Set(cooling.channels.map(c => c.id));
    return cooling.selectableFanIds.filter(id => listed.has(id));
  }, [cooling.selectableFanIds, cooling.channels]);
  const allSelected = selectableIds.length > 0 && selectableIds.every(id => selectedFanIds.has(id));

  // Per-hub-group collapse state, same persistence key as the desktop page so
  // the choice carries across surfaces on the same install.
  const [collapsedFanGroups, setCollapsedFanGroups] = usePersistentState<string[]>('cooling.collapsedFanGroups', []);
  const isFanGroupCollapsed = (key: string) => collapsedFanGroups.includes(key);
  const toggleFanGroup = (key: string) =>
    setCollapsedFanGroups(prev => prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]);

  // Selecting a curve highlights every connected fan bound to it.
  const highlightedFanIds = useMemo(() => {
    const s = new Set<string>();
    if (!selectedCurveId) return s;
    for (const [fanId, st] of Object.entries(fanStates)) {
      if (st.curveId === selectedCurveId) s.add(fanId);
    }
    return s;
  }, [selectedCurveId, fanStates]);

  const hazardByFan = useMemo(() => hazardMessages(cooling.hazards, t), [cooling.hazards, t]);

  const renderFan = (ch: FanChannel) => (
    <FanCard
      key={ch.id} channel={ch} state={fanStates[ch.id]} curves={curves}
      missingSourceCurveIds={missingIds}
      hazard={hazardByFan[ch.id]}
      compact
      selected={selectedFanIds.has(ch.id)}
      onSelect={() => cooling.toggleFanSelection(ch.id)}
      onSelectOnly={() => cooling.setSelectedFanIds(new Set([ch.id]))}
      bulk={cooling.bulkForFan(ch)}
      calibrating={calibrating}
      canCreateCurve={cooling.canAddCurve}
      highlighted={highlightedFanIds.has(ch.id)}
      hubMode={ch.deviceId ? hubModes[ch.deviceId] : undefined}
      hubSupportsFirmware={ch.deviceId?.startsWith('np50:') || ch.deviceId?.startsWith('qseries:')}
      hubSupportsBios={!ch.deviceId?.startsWith('np50:') && !ch.deviceId?.startsWith('corsair:')}
      onSetMode={v => cooling.setFanMode(ch.id, v)}
      onCreateCurve={() => cooling.createCurveAndAssign(ch.id)}
      onRename={cooling.renameFan}
      onSpeedChange={cooling.setFanSpeed}
      onTogglePin={cooling.setFanPin}
      onToggleControlled={cooling.setFanControlled}
      onSetRole={cooling.setFanRole}
    />
  );

  const groups = new Map<string | null, FanChannel[]>();
  for (const ch of cooling.channels) {
    const key = ch.deviceId || null;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(ch);
  }

  const blocks: ReactNode[] = [];
  // Motherboard headers first, flat - this surface has no group header for them.
  const mobo = groups.get(null);
  if (mobo) for (const ch of mobo) blocks.push(renderFan(ch));
  // Then one collapsible group per device, in stable order.
  const deviceKeys = Array.from(groups.keys()).filter((k): k is string => !!k).sort();
  for (const key of deviceKeys) {
    const list = groups.get(key)!;
    const deviceName = fanDeviceGroupName(key, list[0].deviceName);
    blocks.push(
      <CollapsibleSection
        key={key}
        compact
        title={deviceName}
        ariaLabel={deviceName}
        open={!isFanGroupCollapsed(key)}
        onToggle={() => toggleFanGroup(key)}
        right={<span className={pageStyles.fanGroupCount}>{list.length}</span>}
      >
        <div className={pageStyles.fanGroupChildren}>{list.map(renderFan)}</div>
      </CollapsibleSection>,
    );
  }

  return (
    <div className={styles.fanCol}>
      {selectableIds.length > 0 && (
        <div className={styles.bulkRow}>
          <Button
            tone="ghost"
            size="sm"
            icon={<CheckCheck />}
            disabled={allSelected}
            onClick={() => cooling.setSelectedFanIds(new Set(selectableIds))}
          >
            {t('lighting.ledMap.selectAll')}
          </Button>
          <Button
            tone="ghost"
            size="sm"
            icon={<Ban />}
            disabled={selectedFanIds.size === 0}
            onClick={() => cooling.setSelectedFanIds(new Set())}
          >
            {t('lighting.ledMap.selectNone')}
          </Button>
        </div>
      )}
      {cooling.activeMode === 'off' && (
        <Notice tone="info" role="status">{t('cooling.mode.off.banner')}</Notice>
      )}
      {calibrating && <p className={styles.calibratingHint}>{t('cooling.calibrate.locked')}</p>}
      {/* Same input lock the desktop page applies to its fan rail: a running
          calibration owns the duty cycle, so every control underneath goes
          inert until it finishes. React 19 treats inert as a real boolean
          prop - an empty-string cast renders nothing. */}
      <div
        inert={calibrating || undefined}
        aria-hidden={calibrating || undefined}
        className={styles.fanList}
      >
        {blocks}
      </div>
    </div>
  );
}
