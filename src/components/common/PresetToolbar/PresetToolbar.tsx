import { useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { RotateCcw, Pencil, Trash2, Plus, Import, AppWindow, Download, Upload, Sparkles, Copy } from 'lucide-react';
import { useTranslation } from '../../../lib/i18n';
import { isNameTaken } from '../../../lib/nameCollision';
import { Button } from '../Button/Button';
import { HistoryButtons } from './HistoryButtons';
import { Select, type SelectOption } from '../Select/Select';
import { HoverTooltip } from '../HoverTooltip/HoverTooltip';
import { ConfirmModal } from '../ConfirmModal/ConfirmModal';
import { PromptModal } from '../PromptModal/PromptModal';
import { useToastSafe } from '../Toast/Toast';
import styles from './PresetToolbar.module.scss';

export const PRESET_CAP = 10;

/** A non-preset dropdown entry: a built-in mode. */
export interface PresetToolbarEntry {
  id: string;
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
  /** A built-in that is the unsaved live setup, so preset actions treat it as no preset. */
  live?: boolean;
}

const BUILTIN_PREFIX = '__builtin__:';

export interface PresetToolbarPreset {
  id: string;
  name: string;
  /** Marks the preset with an app glyph: an app in focus activates it. */
  hasApps?: boolean;
}

interface PresetToolbarProps {
  presets: PresetToolbarPreset[];
  activeId: string | null;
  presetCount: number;
  cap?: number;
  onLoad: (id: string) => void;
  /** `fresh`: true starts from the stock defaults, false copies the active preset,
   *  or saves the live setup when none is active. `id` is the new preset's. */
  onCreate: (name: string, opts: { fresh: boolean }) => Promise<{ error: boolean; msg?: string; id?: string }>;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
  /** Called with the active preset's id as its delete confirm opens. */
  onDeleteConfirmOpen?: (id: string) => void;
  /** Warning shown in the delete confirm; null disables Delete while the caller still resolves it. */
  deleteNote?: string | null;
  /** Appends an "Import preset..." option after "New preset...", disabled at
   *  cap the same way. Omit to hide the option entirely (every existing
   *  caller). */
  onImport?: (liveName?: string) => void;
  /** i18n key for the import option's label, falling back to
   *  `${translationPrefix}.importOption` like resetLabelKey does for reset. */
  importLabelKey?: string;
  /** Greys the import option out while the caller cannot accept one (the
   *  cooling page during a fan calibration), on top of the cap rule. */
  importDisabled?: boolean;
  /** Appends an "Import starter presets..." option after "Import preset...",
   *  labelled `${translationPrefix}.importStartersOption`. Omit to hide it. */
  onImportStarters?: () => void;
  /** Appends an "Export..." option next to Rename/Apps/Delete, for the
   *  active preset (with none, the live setup is saved first). Omit to hide
   *  the option entirely. */
  onExport?: (id: string, name: string) => void;
  /** Appends an "Import file..." option after "New preset..."/"Import...",
   *  for a local package distinct from onImport's own source (e.g. Elgato).
   *  Omit to hide the option entirely (every existing caller). */
  onImportFile?: (liveName?: string) => void;
  /** Like onImportFile, but PresetToolbar owns the hidden file input and hands
   *  the chosen File directly to the caller. */
  onImportPresetFile?: (file: File, liveName?: string) => void;
  /** File accept filter for onImportPresetFile (defaults to ".nexus-preset"). */
  importFileAccept?: string;
  /** Marks the import options as off limits to a Remote Assist rep. */
  importNoRep?: boolean;
  /** i18n key shown when a create fails below the cap with no message from
   *  the caller (a refused write that is not the limit). Omit to fall back to
   *  the cap message. */
  createFailedKey?: string;
  /** Undo/Redo controls, plus Reset when `onReset` is supplied. Off for
   *  callers with no editable history to undo; on (default) matches the
   *  original lighting-canvas toolbar. */
  showHistory?: boolean;
  canUndo?: boolean;
  canRedo?: boolean;
  onReset?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  /** Prefix for every string key this toolbar reads, so a caller can supply
   *  its own translated copy instead of the lighting layout-preset strings. */
  translationPrefix?: string;
  /** Full i18n key overrides for just the reset button/confirm text, when
   *  `translationPrefix`'s reset wording is lighting-specific ("Reset
   *  layout") and doesn't fit this caller's domain. Fall back to
   *  `${translationPrefix}.reset` / `.resetConfirm`. */
  resetLabelKey?: string;
  resetConfirmKey?: string;
  /** Adds an "Apps" option that opens the caller's app-binding modal (with no
   *  preset active, the live setup is saved first, and the caller may not hold
   *  the new preset yet). Omit to hide the option entirely. */
  onManageApps?: (preset: { id: string; name: string }) => void;
  /** Renders as a page-header rail: a fixed-width control that every page
   *  hands to ViewHeader's tabActions slot, so the preset box sits identically
   *  on all of them. Off for the in-modal callers, which size themselves. */
  rail?: boolean;
  /** Hides the create/rename options - both open a PromptModal text input,
   *  unusable on a keyboardless surface. Switching and deleting stay
   *  available. Defaults to true (every existing caller keeps typing). */
  allowCreateRename?: boolean;
  /** Hides the delete option - for a caller whose delete route is
   *  LocalhostOnly (a paired panel's own request would just fail there).
   *  Defaults to true (every existing caller's delete route accepts a
   *  panel). */
  allowDelete?: boolean;
  /** Built-in entries listed before the presets (e.g. a mode that is not a preset).
   *  While one is active (`activeBuiltinId`), the per-preset actions (rename,
   *  apps, export, delete) and Reset are not offered; Undo/Redo stay. A `live`
   *  one counts as no preset for those actions instead. */
  builtins?: PresetToolbarEntry[];
  activeBuiltinId?: string | null;
  onSelectBuiltin?: (id: string) => void;
  /** Names a preset may not take besides its siblings', e.g. built-ins the caller lists itself; matched without case. */
  reservedNames?: readonly string[];
  /** Group header over the presets in the menu, below the built-ins. Omit for the plain divider. */
  presetsHeader?: string;
  /** The caller has no unsaved live setup to save right now, so having no
   *  active preset offers no preset actions and takes no extra import slot. */
  noLiveSetup?: boolean;
  /** Small text drawn after the active preset's name in the closed selector; `hint` is its tooltip and the active row's second line in the menu. */
  activeBadge?: { text: string; hint?: string };
  /** Label of a menu action that copies the active preset under a typed name
   *  (onCreate with fresh false). It replaces the create prompt's "Duplicate
   *  current" button, so the copy has one entry point. Confirm reads `${translationPrefix}.duplicate`. */
  duplicateOptionLabel?: string;
}

export function PresetToolbar({
  presets, activeId, presetCount, cap = PRESET_CAP,
  onLoad, onCreate, onRename, onDelete, onDeleteConfirmOpen, deleteNote, onImport, importLabelKey, importDisabled, onImportStarters, onManageApps,
  onExport, onImportFile, onImportPresetFile, importFileAccept = '.nexus-preset', importNoRep, createFailedKey,
  showHistory = true, canUndo = false, canRedo = false, onReset, onUndo, onRedo,
  translationPrefix = 'lighting.layoutPresets',
  resetLabelKey, resetConfirmKey,
  allowCreateRename = true,
  allowDelete = true,
  builtins = [], activeBuiltinId = null, onSelectBuiltin, reservedNames = [], presetsHeader, noLiveSetup,
  activeBadge, duplicateOptionLabel,
  rail,
}: PresetToolbarProps) {
  const { t } = useTranslation();
  const toast = useToastSafe();
  const key = (suffix: string) => `${translationPrefix}.${suffix}`;
  const resetKey = resetLabelKey ?? key('reset');
  const resetConfirmMessageKey = resetConfirmKey ?? key('resetConfirm');
  const importKey = importLabelKey ?? key('importOption');
  const [promptOpen, setPromptOpen] = useState(false);
  // saveAs: Rename with no preset active, which saves the live setup under the typed name.
  const [promptMode, setPromptMode] = useState<'create' | 'rename' | 'saveAs' | 'duplicate'>('create');
  const [saveAsName, setSaveAsName] = useState('');
  // Snapshot taken on open: the caller may stop offering the action while the prompt is up.
  const [promptDuplicate, setPromptDuplicate] = useState<{ label: string | null; offered: boolean }>({ label: null, offered: false });
  const savingRef = useRef(false);
  // Snapshot taken on open: an app focus can switch the active preset while the confirm is up.
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [lastAttemptedValue, setLastAttemptedValue] = useState('');
  const importFileInputRef = useRef<HTMLInputElement>(null);
  const hasImportFile = !!onImportFile || !!onImportPresetFile;

  const activePreset = presets.find(p => p.id === activeId) ?? null;
  const atCap = presetCount >= cap;

  const presetActionsOn = !!activeId && !activeBuiltinId;
  const noPreset = !noLiveSetup && !activeId && (!activeBuiltinId || !!builtins.find(b => b.id === activeBuiltinId)?.live);
  // With no preset active, an import saves the live setup first, so it needs two slots.
  const importAtCap = noPreset ? presetCount >= cap - 1 : atCap;
  const reserved = reservedNames.map(name => ({ id: name, name }));
  const nameTaken = (v: string, excludeId?: string) => isNameTaken(presets, v, excludeId) || isNameTaken(reserved, v);
  const nextDefaultName = (): string => {
    let n = presetCount + 1;
    let name = t(key('defaultName'), { n });
    while (nameTaken(name)) name = t(key('defaultName'), { n: ++n });
    return name;
  };
  const divider = (id: string) => ({ value: `__sep__${id}`, label: '', divider: true });
  const entryOption = (prefix: string) => (e: PresetToolbarEntry) => ({
    value: `${prefix}${e.id}`,
    label: e.label,
    ...(e.icon ? { icon: e.icon } : {}),
    ...(e.disabled ? { disabled: true } : {}),
  });
  const presetOptions = presets.map(p => ({
    value: p.id,
    label: p.name,
    ...(activeBadge?.hint && presetActionsOn && p.id === activeId ? { description: activeBadge.hint } : {}),
    ...(p.hasApps ? { icon: <AppWindow size={14} aria-hidden /> } : {}),
  }));
  const headed = presetsHeader && presetOptions.length > 0 ? [{ value: '__header__', label: presetsHeader, header: true }, ...presetOptions] : presetOptions;
  const groups = [
    builtins.map(entryOption(BUILTIN_PREFIX)),
    headed,
  ].filter(g => g.length > 0);
  const actionOptions = [
    ...(allowCreateRename ? [{ value: '__create__', label: t(key('newOption')), className: styles.createOption, disabled: atCap, icon: <Plus size={14} /> }] : []),
    ...(onImport ? [{ value: '__import__', label: t(importKey), className: styles.createOption, disabled: importAtCap || !!importDisabled, noRep: importNoRep, icon: <Import size={14} /> }] : []),
    ...(onImportStarters ? [{ value: '__importStarters__', label: t(key('importStartersOption')), className: styles.createOption, disabled: importAtCap, noRep: importNoRep, icon: <Sparkles size={14} /> }] : []),
    ...(hasImportFile ? [{ value: '__importFile__', label: t(key('importFileOption')), className: styles.createOption, disabled: importAtCap, noRep: importNoRep, icon: <Upload size={14} /> }] : []),
  ];

  // With no preset active these save the live setup first, so they need a free slot.
  const savedOption = (value: string, label: string, icon: ReactNode) => ({
    value, label: t(key(label)), className: styles.actionOption, icon, ...(noPreset && atCap ? { disabled: true } : {}),
  });
  const offerDuplicate = !!duplicateOptionLabel && allowCreateRename && presetActionsOn;
  const savedActions = presetActionsOn || noPreset ? [
    ...(offerDuplicate ? [{ value: '__duplicate__', label: duplicateOptionLabel, className: styles.actionOption, icon: <Copy size={14} />, disabled: atCap }] : []),
    ...(allowCreateRename ? [savedOption('__rename__', 'rename', <Pencil size={14} />)] : []),
    ...(onManageApps ? [savedOption('__apps__', 'apps', <AppWindow size={14} />)] : []),
    ...(onExport ? [savedOption('__export__', 'export', <Download size={14} />)] : []),
    ...(allowDelete && presetActionsOn ? [savedOption('__delete__', 'delete', <Trash2 size={14} />)] : []),
  ] : [];

  const selectOptions = [
    ...groups.flatMap((g, i) => (i === 0 || presetsHeader ? g : [divider(`g${i}`), ...g])),
    ...(savedActions.length > 0 ? [
      ...(groups.length > 0 ? [divider('actions')] : []),
      ...savedActions,
    ] : builtins.length > 0 && actionOptions.length > 0 ? [divider('create')] : []),
    ...actionOptions,
  ];

  const createFailedMessage = (msg?: string) =>
    msg ?? (createFailedKey && !atCap ? t(createFailedKey) : t(key('capReached'), { max: cap }));

  // Saves the live setup under the next default name, then runs `action` on the new preset.
  const saveThen = async (action: (id: string, name: string) => void) => {
    if (savingRef.current) return;
    savingRef.current = true;
    try {
      const name = nextDefaultName();
      const result = await onCreate(name, { fresh: false });
      if (result.error) toast.push({ title: createFailedMessage(result.msg) });
      else if (result.id) action(result.id, name);
    } finally {
      savingRef.current = false;
    }
  };

  const runPresetAction = (action: (id: string, name: string) => void) => {
    if (noPreset) void saveThen(action);
    else if (activeId) action(activeId, activePreset?.name ?? activeId);
  };

  const handleSelectChange = (value: string) => {
    if (value.startsWith(BUILTIN_PREFIX)) { onSelectBuiltin?.(value.slice(BUILTIN_PREFIX.length)); return; }
    if (presets.some(p => p.id === value)) { onLoad(value); return; }
    if (value === '__import__') {
      if (noPreset) onImport?.(nextDefaultName());
      else onImport?.();
      return;
    }
    if (value === '__importStarters__') { onImportStarters?.(); return; }
    if (value === '__create__') {
      setPromptDuplicate({ label: null, offered: offerDuplicate });
      setPromptMode('create');
      setCreateError(null);
      setPromptOpen(true);
      return;
    }
    if (value === '__duplicate__') {
      setPromptDuplicate({ label: duplicateOptionLabel ?? null, offered: true });
      setSaveAsName(nextDefaultName());
      setPromptMode('duplicate');
      setCreateError(null);
      setPromptOpen(true);
      return;
    }
    if (value === '__rename__') {
      if (noPreset) setSaveAsName(nextDefaultName());
      setPromptMode(noPreset ? 'saveAs' : 'rename');
      setCreateError(null);
      setPromptOpen(true);
      return;
    }
    if (value === '__apps__') { if (onManageApps) runPresetAction((id, name) => onManageApps({ id, name })); return; }
    if (value === '__export__') { if (onExport) runPresetAction(onExport); return; }
    if (value === '__delete__') {
      if (!activeId) return;
      onDeleteConfirmOpen?.(activeId);
      setDeleteTarget({ id: activeId, name: activePreset?.name ?? '' });
      return;
    }
    if (value === '__importFile__') {
      if (onImportFile) {
        if (noPreset) onImportFile(nextDefaultName());
        else onImportFile();
      } else if (onImportPresetFile) {
        importFileInputRef.current?.click();
      }
      return;
    }
  };

  const createValidate = (v: string): string | null => {
    if (!createError) return null;
    if (v !== lastAttemptedValue) {
      setCreateError(null);
      return null;
    }
    return createError;
  };

  const validate = (v: string): string | null => {
    const excludeId = promptMode === 'rename' ? (activeId ?? undefined) : undefined;
    if (nameTaken(v, excludeId)) return t(key('duplicateName'));
    return promptMode === 'rename' ? null : createValidate(v);
  };

  const runCreate = async (name: string, fresh: boolean): Promise<string | null> => {
    setLastAttemptedValue(name);
    const result = await onCreate(name, { fresh });
    if (result.error) {
      const msg = createFailedMessage(result.msg);
      setCreateError(msg);
      return msg;
    }
    setCreateError(null);
    setPromptOpen(false);
    return null;
  };

  const handlePromptConfirm = async (name: string) => {
    if (promptMode !== 'rename') {
      return runCreate(name, promptMode === 'create');
    }
    if (activeId) onRename(activeId, name);
    setPromptOpen(false);
    return null;
  };

  const canDuplicate = promptMode === 'create' && !!activePreset && !activeBuiltinId && !promptDuplicate.offered;

  const renderBadgedValue = activeBadge && presetActionsOn ? (option: SelectOption) => (
    <span className={styles.badgedValue}>
      <span className={styles.badgedName}>
        {option.icon && <span className={styles.badgedIcon} aria-hidden="true">{option.icon}</span>}
        {option.label}
      </span>
      <HoverTooltip body={activeBadge.hint}>
        <span className={styles.usageBadge}>{activeBadge.text}</span>
      </HoverTooltip>
    </span>
  ) : undefined;

  const handlePresetFileSelected = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (noPreset) onImportPresetFile?.(file, nextDefaultName());
    else onImportPresetFile?.(file);
  };

  return (
    <div className={rail ? `${styles.toolbar} ${styles.toolbarRail}` : styles.toolbar}>
      {onImportPresetFile && (
        <input
          ref={importFileInputRef}
          type="file"
          accept={importFileAccept}
          style={{ display: 'none' }}
          onChange={handlePresetFileSelected}
        />
      )}
      <Select
        value={activeBuiltinId ? `${BUILTIN_PREFIX}${activeBuiltinId}` : (activeId ?? '')}
        onChange={handleSelectChange}
        options={selectOptions}
        ariaLabel={t(key('placeholder'))}
        placeholder={t(key('placeholder'))}
        className={styles.presetSelect}
        renderValue={renderBadgedValue}
      />
      {showHistory && (
        <>
          {onReset && !activeBuiltinId && (
            <>
              <Button
                tone="ghost"
                size="sm"
                icon={<RotateCcw size={14} />}
                title={t(resetKey)}
                aria-label={t(resetKey)}
                onClick={() => setResetConfirmOpen(true)}
              />
              <div className={styles.sep} aria-hidden="true" />
            </>
          )}
          <HistoryButtons
            canUndo={canUndo}
            canRedo={canRedo}
            onUndo={onUndo}
            onRedo={onRedo}
            undoLabel={t(key('undo'))}
            redoLabel={t(key('redo'))}
          />
        </>
      )}
      <PromptModal
        open={promptOpen}
        title={promptMode === 'duplicate' ? promptDuplicate.label ?? '' : t(promptMode === 'create' ? key('createTitle') : key('namePrompt'))}
        initialValue={promptMode === 'rename' ? (activePreset?.name ?? '')
          : promptMode === 'saveAs' || promptMode === 'duplicate' ? saveAsName : t(key('defaultName'), { n: presetCount + 1 })}
        maxLength={20}
        confirmLabel={promptMode === 'create' ? t(key('new')) : promptMode === 'duplicate' ? t(key('duplicate')) : t(key('rename'))}
        validate={validate}
        secondary={canDuplicate ? { label: t(key('duplicateCurrent')), onClick: name => runCreate(name, false) } : undefined}
        onConfirm={handlePromptConfirm}
        onCancel={() => { setPromptOpen(false); setCreateError(null); }}
      />
      <ConfirmModal
        open={deleteTarget !== null}
        title={t(key('delete'))}
        message={t(key('deleteConfirm'), { name: deleteTarget?.name ?? '' })}
        note={deleteNote ?? undefined}
        // eslint-disable-next-line i18next/no-literal-string -- enum tone value, not user-facing text
        noteTone="warning"
        confirmDisabled={deleteNote === null}
        onConfirm={() => { if (deleteTarget) { onDelete(deleteTarget.id); } setDeleteTarget(null); }}
        onCancel={() => setDeleteTarget(null)}
      />
      {showHistory && onReset && (
        <ConfirmModal
          open={resetConfirmOpen}
          title={t(resetKey)}
          message={t(resetConfirmMessageKey)}
          onConfirm={() => { setResetConfirmOpen(false); onReset?.(); }}
          onCancel={() => setResetConfirmOpen(false)}
        />
      )}
    </div>
  );
}
