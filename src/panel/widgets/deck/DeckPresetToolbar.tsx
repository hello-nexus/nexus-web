import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { History, Layers } from 'lucide-react';
import { useTranslation } from '../../../lib/i18n';
import { useToastSafe } from '../../../components/common/Toast/Toast';
import { PresetToolbar } from '../../../components/common/PresetToolbar/PresetToolbar';
import { PresetAppsModal } from '../lighting/page/PresetAppsModal';
import { usePrivilegedImport } from '../../../components/common/PrivilegedImportDialog/usePrivilegedImport';
import {
  exportDeckPreset, importDeckPreset, setDeckPresetApps,
  type DeckInstanceMode, type PresetApp,
} from '../../../api/deck';
import { presetImportErrorKey } from '../../../api/presetTransfer';
import { findOtherDeckPresetUsage, findOtherDeckPresetUsers } from './deckPresetUsers';
import { useTopicCallback } from '../../../hooks/useMultiplexSocket';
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

export interface DeckPresetToolbarProps {
  deck: UseDeckInstanceResult;
  /** `deck`'s own instance id, left out of the delete confirm's list of other users. */
  instanceId: string;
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
  deck, instanceId, desktopActions, allowPageSwitcher = false, rail, activatePreset, onDelete, onUndo, onRedo, onReset, onImport, onImportStarters,
}: DeckPresetToolbarProps) {
  const { t, language } = useTranslation();
  const toast = useToastSafe();
  const privilegedImport = usePrivilegedImport();
  const recentApps = deck.instance?.mode === 'recentApps';
  const pageSwitcher = deck.instance?.mode === 'pageSwitcher';
  // Snapshot taken on open: an app focus can switch the active preset while the modal is up.
  const [appsTarget, setAppsTarget] = useState<{ id: string; name: string; apps: PresetApp[] } | null>(null);
  const importFileInputRef = useRef<HTMLInputElement>(null);
  const [deleteNote, setDeleteNote] = useState<string | null | undefined>(undefined);
  const deleteLookupRef = useRef(0);

  const activeId = deck.instance?.activePresetId ?? null;
  const [usage, setUsage] = useState<{ presetId: string; count: number; names: string[] } | null>(null);
  const usageLookupRef = useRef(0);
  const dashboardName = t('nav.dashboard');

  const lookUpUsage = useCallback(() => {
    const token = ++usageLookupRef.current;
    if (!activeId) { setUsage(null); return; }
    findOtherDeckPresetUsage(activeId, instanceId, dashboardName)
      .then(found => ({ presetId: activeId, ...found }), () => null)
      .then(next => { if (usageLookupRef.current === token) setUsage(next); });
  }, [activeId, instanceId, dashboardName]);

  useEffect(lookUpUsage, [lookUpUsage]);
  // Another deck or widget switching presets changes who shares this one.
  useTopicCallback('deck', !!activeId, useCallback((data: unknown) => {
    if ((data as { kind?: string }).kind === 'active') lookUpUsage();
  }, [lookUpUsage]));

  const shared = !!usage && usage.presetId === activeId && usage.count > 0 && !recentApps && !pageSwitcher;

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

  // Another deck or widget on this preset moves to the next one when it is deleted.
  const lookUpDeleteNote = (id: string) => {
    const token = ++deleteLookupRef.current;
    setDeleteNote(null);
    findOtherDeckPresetUsers(id, instanceId, t('nav.dashboard'))
      .then(names => names.length ? t('panel.settings.deck.presets.deleteAlsoUsedBy', { names: new Intl.ListFormat(language, { type: 'conjunction' }).format(names) }) : undefined)
      .catch(() => undefined)
      .then(note => { if (deleteLookupRef.current === token) setDeleteNote(note); });
  };

  const runImport = async (file: File) => {
    const result = await privilegedImport.run(mode => importDeckPreset(file, mode));
    if (!result) return;
    if (result.kind === 'ok') {
      pick(result.preset.id);
      return;
    }
    if (result.kind === 'conflict') {
      toast.push({ title: result.msg || t('panel.settings.deck.presets.duplicateName') });
      return;
    }
    toast.push({ title: t(result.kind === 'desktopOnly' ? presetImportErrorKey('deck_action_requires_desktop') : 'panel.settings.deck.presets.importFailed') });
  };

  const onImportFileSelected = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void runImport(file);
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
        // A deck always points at a preset.
        noLiveSetup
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
        onDeleteConfirmOpen={desktopActions ? lookUpDeleteNote : undefined}
        deleteNote={desktopActions ? deleteNote : undefined}
        onManageApps={desktopActions ? ({ id, name }) => setAppsTarget({ id, name, apps: deck.presets.find(p => p.id === id)?.apps ?? [] }) : undefined}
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
        activeBadge={shared ? {
          text: t('panel.settings.deck.presets.usedByCount', { count: usage.count }),
          hint: t('panel.settings.deck.presets.usedBy', { names: new Intl.ListFormat(language, { type: 'conjunction' }).format(usage.names) }),
        } : undefined}
        duplicateOptionLabel={shared ? t('panel.settings.deck.presets.duplicateForThisDeck') : undefined}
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
      {privilegedImport.dialog}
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
