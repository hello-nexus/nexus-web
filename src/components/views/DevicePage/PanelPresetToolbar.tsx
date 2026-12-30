import { useCallback, useEffect, useMemo, useState } from 'react';
import { PresetToolbar } from '../../common/PresetToolbar/PresetToolbar';
import { useToastSafe } from '../../common/Toast/Toast';
import { usePrivilegedImport } from '../../common/PrivilegedImportDialog/usePrivilegedImport';
import { PresetAppsModal } from '../../../panel/widgets/lighting/page/PresetAppsModal';
import { useTopicCallback } from '../../../hooks/useMultiplexSocket';
import { useTranslation } from '../../../lib/i18n';
import { presetImportErrorKey } from '../../../api/presetTransfer';
import {
  activatePanelPreset,
  createPanelPreset,
  deletePanelPreset,
  exportPanelPreset,
  fetchPanelPresets,
  importPanelPreset,
  renamePanelPreset,
  setPanelPresetApps,
  type PanelPreset,
  type PanelPresetsResponse,
} from '../../../api/panel';

interface PanelPresetToolbarProps {
  deviceId: string;
  /** The page's edit history. A preset load or delete replaces the whole look, so it calls `onReplaced`. */
  history?: { canUndo: boolean; canRedo: boolean; onUndo: () => void; onRedo: () => void; onReplaced: () => void };
}

/** One panel's presets: load, save as new, rename, delete, and the apps
 *  whose focus loads a preset. */
export function PanelPresetToolbar({ deviceId, history }: PanelPresetToolbarProps) {
  const { t } = useTranslation();
  const toast = useToastSafe();
  const privilegedImport = usePrivilegedImport();
  const [state, setState] = useState<PanelPresetsResponse>({ presets: [], activeId: null });
  const [appsTarget, setAppsTarget] = useState<PanelPreset | null>(null);

  const apply = useCallback((res: PanelPresetsResponse | null) => {
    if (res) setState(res);
  }, []);

  const reload = useCallback(() => {
    void fetchPanelPresets(deviceId).then(apply);
  }, [deviceId, apply]);

  useEffect(reload, [reload]);

  // The service loads a preset on app focus and broadcasts the device.
  useTopicCallback('panel/device', true, raw => {
    if ((raw as { deviceId?: string } | null)?.deviceId === deviceId) reload();
  });

  const takenApps = useMemo(() => {
    const out: Record<string, string> = {};
    for (const preset of state.presets) {
      if (preset.id === appsTarget?.id) continue;
      for (const app of preset.apps) {
        out[app.id] = preset.name;
        if (app.processName) out[app.processName] = preset.name;
      }
    }
    return out;
  }, [state.presets, appsTarget?.id]);

  return (
    <>
      <PresetToolbar
        rail
        showHistory={!!history}
        canUndo={history?.canUndo}
        canRedo={history?.canRedo}
        onUndo={history?.onUndo}
        onRedo={history?.onRedo}
        presets={state.presets.map(p => ({ id: p.id, name: p.name, hasApps: p.apps.length > 0 }))}
        activeId={state.activeId}
        presetCount={state.presets.length}
        onLoad={id => { void activatePanelPreset(deviceId, id).then(res => { if (res) history?.onReplaced(); apply(res); }); }}
        onCreate={async (name, { fresh }) => {
          const res = await createPanelPreset(deviceId, name, fresh);
          if (!res) return { error: true };
          // A fresh preset replaces the layout and theme; a copy leaves them as they are.
          if (fresh) history?.onReplaced();
          setState(res);
          return { error: false, id: res.activeId ?? undefined };
        }}
        onRename={(id, name) => { void renamePanelPreset(deviceId, id, name).then(apply); }}
        onDelete={id => { void deletePanelPreset(deviceId, id).then(res => { if (res) history?.onReplaced(); apply(res); }); }}
        onManageApps={({ id, name }) => {
          setAppsTarget(state.presets.find(p => p.id === id) ?? { id, name, apps: [] });
        }}
        onExport={(id, name) => { void exportPanelPreset(deviceId, id, name); }}
        onImportPresetFile={(file, liveName) => {
          void privilegedImport.run(mode => importPanelPreset(deviceId, file, liveName, mode)).then(res => {
            if (!res) return;
            if (res.kind === 'ok') {
              history?.onReplaced();
              apply(res.data);
            } else {
              toast.push({ title: t(presetImportErrorKey(res.code)) });
            }
          });
        }}
      />
      {privilegedImport.dialog}
      {appsTarget && (
        <PresetAppsModal
          presetName={appsTarget.name}
          apps={appsTarget.apps}
          taken={takenApps}
          onSave={async apps => {
            const result = await setPanelPresetApps(deviceId, appsTarget.id, apps);
            if (result.kind === 'conflict') {
              return {
                message: t('lighting.layoutPresets.appsTaken', {
                  app: result.conflict.appName,
                  preset: result.conflict.presetName,
                }),
                failed: false,
              };
            }
            if (result.kind === 'failed') return { message: t('lighting.layoutPresets.appsSaveFailed'), failed: true };
            setAppsTarget(null);
            reload();
            return null;
          }}
          onClose={() => setAppsTarget(null)}
        />
      )}
    </>
  );
}
