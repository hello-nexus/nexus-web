import { useCallback, useEffect, useState } from 'react';
import { PresetToolbar } from '../../common/PresetToolbar/PresetToolbar';
import { useToastSafe } from '../../common/Toast/Toast';
import { useTopicCallback } from '../../../hooks/useMultiplexSocket';
import { useTranslation } from '../../../lib/i18n';
import { presetImportErrorKey } from '../../../api/presetTransfer';
import {
  activateDashboardPreset,
  createDashboardPreset,
  deleteDashboardPreset,
  exportDashboardPreset,
  fetchDashboardPresets,
  importDashboardPreset,
  renameDashboardPreset,
  type DashboardPresetsResponse,
} from '../../../api/dashboardPresets';
import type { UseDashboardLayoutResult } from '../../../panel/engine/useDashboardLayout';

interface DashboardPresetToolbarProps {
  layoutState: UseDashboardLayoutResult;
}

export function DashboardPresetToolbar({ layoutState }: DashboardPresetToolbarProps) {
  const { t } = useTranslation();
  const toast = useToastSafe();
  const { flush, replaceFromService, resetHistory, canUndo, canRedo, undo, redo } = layoutState;
  const [state, setState] = useState<DashboardPresetsResponse | null>(null);

  const apply = useCallback((res: DashboardPresetsResponse | null) => {
    if (res) setState(res);
  }, []);

  const reload = useCallback(() => {
    void fetchDashboardPresets().then(apply);
  }, [apply]);

  useEffect(reload, [reload]);
  useTopicCallback('prefs', true, reload);

  const presets = state?.presets ?? [];

  return (
    <PresetToolbar
      rail
      canUndo={canUndo}
      canRedo={canRedo}
      onUndo={undo}
      onRedo={redo}
      presets={presets}
      activeId={state?.activeId ?? null}
      presetCount={presets.length}
      onLoad={id => { void replaceFromService(() => activateDashboardPreset(id)).then(apply); }}
      onCreate={async (name, { fresh }) => {
        await flush();
        const res = await createDashboardPreset(name, fresh);
        if (!res) return { error: true };
        // A fresh preset replaces the layout; a copy leaves it as it is.
        if (fresh) resetHistory();
        setState(res);
        return { error: false };
      }}
      onRename={(id, name) => { void renameDashboardPreset(id, name).then(apply); }}
      onDelete={id => { void replaceFromService(() => deleteDashboardPreset(id)).then(apply); }}
      onExport={id => {
        const preset = presets.find(p => p.id === id);
        void (async () => {
          await flush();
          await exportDashboardPreset(id, preset?.name ?? id);
        })();
      }}
      onImportPresetFile={file => {
        void replaceFromService(async () => {
          const res = await importDashboardPreset(file);
          if (res.kind === 'ok') return res.data;
          toast.push({ title: t(presetImportErrorKey(res.code)) });
          return null;
        }).then(apply);
      }}
    />
  );
}
