import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import { History, Layers } from 'lucide-react';
import { useTranslation } from '../../../lib/i18n';
import { useToastSafe } from '../../../components/common/Toast/Toast';
import { PresetToolbar } from '../../../components/common/PresetToolbar/PresetToolbar';
import { PresetAppsModal } from '../lighting/page/PresetAppsModal';
import {
  exportDeckPreset, importDeckPreset, setDeckPresetApps,
  type DeckInstanceMode, type PresetApp,
} from '../../../api/deck';
import type { UseDeckInstanceResult } from './useDeckInstance';

export const DECK_PRESET_CAP = 50;

const DEFAULT_PRESET_KEYS: Record<string, { name: string; key: string }> = {
  'default-essentials': { name: 'Essentials', key: 'panel.settings.deck.defaultPreset.essentials' },
  'default-media': { name: 'Media', key: 'panel.settings.deck.defaultPreset.media' },
  'default-system': { name: 'System', key: 'panel.settings.deck.defaultPreset.system' },
};

/** The service seeds the three starter presets with English names; a seeded preset still carrying its seeded name shows translated, a renamed one shows the user's name. */
export function deckPresetDisplayName(preset: { name: string; templateId?: string }, t: (key: string) => string): string {
  const seeded = preset.templateId ? DEFAULT_PRESET_KEYS[preset.templateId] : undefined;
  return seeded && preset.name === seeded.name ? t(seeded.key) : preset.name;
}

/** Mode to send with a preset activation: picking a preset leaves built-in modes. */
export function modeOnPick(deck: Pick<UseDeckInstanceResult, 'instance'>): DeckInstanceMode | undefined {
  const mode = deck.instance?.mode;
  return mode === 'recentApps' || mode === 'pageSwitcher' ? 'custom' : undefined;
}

const RECENT_APPS_ID = 'recentApps';
const PAGE_SWITCHER_ID = 'pageSwitcher';
const IMPORT_RETRY_TOAST_MS = 15000;

export interface DeckPresetToolbarProps {
  deck: UseDeckInstanceResult;
  /** PUT /deck/presets/{id}/apps, DELETE and the file routes are LocalhostOnly; false hides the controls that drive them. */
  desktopActions: boolean;
  /** Offers the built-in Page switcher mode (Deck widgets on a multi-page panel). */
  allowPageSwitcher?: boolean;
  /** Renders as the page-header rail (ViewHeader's tabActions slot). */
  rail?: boolean;
  /** Activates a preset through the host's own reset (StreamDeckDevicePage also clears its page/folder/selection/live tiles). `mode` is set in the same write. */
  activatePreset: (id: string, mode?: DeckInstanceMode) => void;
  onDelete: (id: string) => void;
  onUndo: () => void;
  onRedo: () => void;
  onReset: () => void;
  /** Import into a host-wide preset (Elgato import); omitted hides the option. */
  onImport?: () => void;
  /** Opens the host's starter presets modal; omitted hides the option. */
  onImportStarters?: () => void;
}

/**
 * The deck preset dropdown: a built-in Recent Apps entry and the host-wide
 * presets. App binding is per preset (the "Apps..." option); the service switches to a
 * bound preset whenever its app is in focus, in every mode but Recent Apps.
 */
export function DeckPresetToolbar({
  deck, desktopActions, allowPageSwitcher = false, rail, activatePreset, onDelete, onUndo, onRedo, onReset, onImport, onImportStarters,
}: DeckPresetToolbarProps) {
  const { t } = useTranslation();
  const toast = useToastSafe();
  const recentApps = deck.instance?.mode === 'recentApps';
  const pageSwitcher = deck.instance?.mode === 'pageSwitcher';
  // Snapshot taken on open: an app focus can switch the active preset while the modal is up.
  const [appsTarget, setAppsTarget] = useState<{ id: string; name: string; apps: PresetApp[] } | null>(null);
  const importFileInputRef = useRef<HTMLInputElement>(null);

  const activeId = deck.instance?.activePresetId ?? null;
  const activeSummary = deck.presets.find(p => p.id === activeId) ?? null;

  const takenApps = useMemo(() => {
    const out: Record<string, string> = {};
    for (const preset of deck.presets) {
      if (preset.id === appsTarget?.id) continue;
      for (const app of preset.apps ?? []) {
        out[app.id] = preset.name;
        if (app.processName) out[app.processName] = preset.name;
      }
    }
    return out;
  }, [deck.presets, appsTarget?.id]);

  const pick = (id: string) => {
    activatePreset(id, modeOnPick(deck));
  };

  const runImport = async (file: File, allowPrivileged: boolean) => {
    const result = await importDeckPreset(file, allowPrivileged);
    if (result.kind === 'ok') {
      pick(result.preset.id);
      return;
    }
    if (result.kind === 'conflict') {
      toast.push({ title: result.msg || t('panel.settings.deck.presets.duplicateName') });
      return;
    }
    if (result.kind === 'privileged') {
      toast.push({
        title: result.msg || t('panel.settings.deck.presets.importPrivileged'),
        action: { label: t('panel.settings.deck.presets.importAnyway'), onClick: () => void runImport(file, true) },
        durationMs: IMPORT_RETRY_TOAST_MS,
      });
      return;
    }
    toast.push({ title: t('panel.settings.deck.presets.importFailed') });
  };

  const onImportFileSelected = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void runImport(file, false);
  };

  const saveApps = async (apps: PresetApp[]) => {
    if (!appsTarget) return null;
    const result = await setDeckPresetApps(appsTarget.id, apps);
    if (result.kind === 'conflict') {
      return { message: t('lighting.layoutPresets.appsTaken', { app: result.conflict.appName, preset: result.conflict.presetName }), failed: false };
    }
    if (result.kind === 'failed') return { message: t('panel.settings.deck.presets.appsSaveFailed'), failed: true };
    // The service broadcasts a `preset` deck-topic frame for this write, which
    // useDeckInstance already applies to `presets`.
    setAppsTarget(null);
    return null;
  };

  return (
    <>
      <PresetToolbar
        rail={rail}
        cap={DECK_PRESET_CAP}
        allowDelete={desktopActions}
        presets={deck.presets.map(p => ({ id: p.id, name: deckPresetDisplayName(p, t), hasApps: !!p.apps?.length }))}
        activeId={activeId}
        presetCount={deck.presets.length}
        builtins={[
          { id: RECENT_APPS_ID, label: t('panel.settings.deck.mode.recentApps'), icon: <History size={14} aria-hidden /> },
          ...(allowPageSwitcher
            ? [{ id: PAGE_SWITCHER_ID, label: t('panel.settings.deck.mode.pageSwitcher'), icon: <Layers size={14} aria-hidden /> }]
            : []),
        ]}
        activeBuiltinId={recentApps ? RECENT_APPS_ID : pageSwitcher ? PAGE_SWITCHER_ID : null}
        onSelectBuiltin={id => deck.setMode(id as DeckInstanceMode)}
        onLoad={pick}
        createFailedKey="panel.settings.deck.presets.createFailed"
        onCreate={(name, { fresh }) => deck.createPreset(name, pick, fresh || !activeId ? { fresh: true } : { copyOfPresetId: activeId })}
        onRename={deck.renamePreset}
        onDelete={onDelete}
        onManageApps={desktopActions ? () => { if (activeSummary) setAppsTarget({ id: activeSummary.id, name: deckPresetDisplayName(activeSummary, t), apps: activeSummary.apps ?? [] }); } : undefined}
        onImport={onImport}
        importNoRep
        onImportStarters={onImportStarters}
        onExport={desktopActions ? id => void exportDeckPreset(id) : undefined}
        onImportFile={desktopActions ? () => importFileInputRef.current?.click() : undefined}
        // Built-in dynamic modes don't edit a preset's undo history.
        showHistory={!recentApps && !pageSwitcher}
        canUndo={deck.canUndo}
        canRedo={deck.canRedo}
        onUndo={onUndo}
        onRedo={onRedo}
        onReset={onReset}
        translationPrefix="panel.settings.deck.presets"
      />
      {desktopActions && (
        <input
          ref={importFileInputRef}
          type="file"
          accept=".nexus-deck"
          style={{ display: 'none' }}
          onChange={onImportFileSelected}
        />
      )}
      {appsTarget && (
        <PresetAppsModal
          presetName={appsTarget.name}
          apps={appsTarget.apps}
          taken={takenApps}
          onSave={saveApps}
          onClose={() => setAppsTarget(null)}
        />
      )}
    </>
  );
}
