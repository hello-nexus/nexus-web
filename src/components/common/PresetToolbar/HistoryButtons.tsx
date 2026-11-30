import { Redo2, Undo2 } from 'lucide-react';
import { isApplePlatform } from '../../../lib/platform';
import { Button } from '../Button/Button';

const isMac = isApplePlatform();

interface HistoryButtonsProps {
  canUndo: boolean;
  canRedo: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  /** Translated names; the shortcut is appended to the tooltip. */
  undoLabel: string;
  redoLabel: string;
}

/** The Undo and Redo pair every editing page shows: PresetToolbar renders it at the end of its row, and pages with no presets place it directly. */
export function HistoryButtons({ canUndo, canRedo, onUndo, onRedo, undoLabel, redoLabel }: HistoryButtonsProps) {
  return (
    <>
      <Button
        tone="ghost"
        size="sm"
        icon={<Undo2 size={14} />}
        // eslint-disable-next-line i18next/no-literal-string -- keyboard modifier key label
        title={`${undoLabel} (${isMac ? 'Cmd' : 'Ctrl'}+Z)`}
        aria-label={undoLabel}
        onClick={onUndo}
        disabled={!canUndo}
      />
      <Button
        tone="ghost"
        size="sm"
        icon={<Redo2 size={14} />}
        // eslint-disable-next-line i18next/no-literal-string -- keyboard modifier key label
        title={`${redoLabel} (${isMac ? 'Cmd' : 'Ctrl'}+Shift+Z)`}
        aria-label={redoLabel}
        onClick={onRedo}
        disabled={!canRedo}
      />
    </>
  );
}
