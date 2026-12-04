import { useEffect, useRef, useState } from 'react';
import { Button } from '../../common/Button/Button';
import { ColorPickerWithPresets } from '../../common/ColorPickerWithPresets/ColorPickerWithPresets';
import { Popover } from '../../common/Popover/Popover';
import { useTranslation } from '../../../lib/i18n';
import { useDrafts, type DraftKey, type PerfOverlayDrafts } from './perfOverlayDrafts';
import { PERF_OVERLAY_COLOR_PRESETS } from './perfOverlayMetrics';
import styles from './PerfOverlayColorButton.module.scss';

/** Beside the swatch, never above or below it, so a popover covers neither the preview nor the row it edits. */
const SIDE_PLACEMENT = 'left-start' as const;

interface ColorButtonProps {
  /** The color shown on the swatch: the item's own, or the overlay's when the item has none. */
  value: string;
  /** Where a color mid-drag is published, so the preview follows it before the release writes it. */
  store: PerfOverlayDrafts;
  draftKey: DraftKey;
  ariaLabel: string;
  onCommit: (hex: string) => void;
  /** Offers "use the overlay color" when set; for an item that carries its own color. */
  onReset?: (() => void) | undefined;
  disabled?: boolean;
}

/** A swatch that opens the shared preset-and-wheel color picker in a popover. */
export function PerfOverlayColorButton({ value, store, draftKey, ariaLabel, onCommit, onReset, disabled }: ColorButtonProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const swatchRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const wasOpenRef = useRef(false);
  const draft = useDrafts(store)[draftKey];
  const shown = typeof draft === 'string' ? draft : value;
  useEffect(() => () => store.clear(draftKey), [store, draftKey]);
  // Closing mid-drag (Escape, an outside press) leaves no unsaved color on the swatch or the preview.
  useEffect(() => { if (!open) store.clear(draftKey); }, [open, store, draftKey]);

  // The popover is portaled to the end of the page, so Tab from the swatch would not reach it: move focus in
  // on open and back to the swatch on close.
  useEffect(() => {
    let frame = 0;
    if (open) {
      // After paint: the portaled popover is hidden until it has measured its position.
      frame = requestAnimationFrame(() => panelRef.current?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true }));
    } else if (wasOpenRef.current) {
      swatchRef.current?.focus();
    }
    wasOpenRef.current = open;
    return () => cancelAnimationFrame(frame);
  }, [open]);

  // Escape closes this popover and nothing under it: the modal's own Escape handling would otherwise
  // dismiss the whole customization modal with it. The capture phase gets there first.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [open]);

  return (
    <span ref={wrapRef} className={styles.wrap}>
      <button
        ref={swatchRef}
        type="button"
        className={styles.swatch}
        style={{ background: shown }}
        aria-label={t('settings.perfOverlay.color.swatchLabel', { name: ariaLabel, color: shown })}
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen(o => !o)}
      />
      <Popover open={open} onClose={() => setOpen(false)} anchorRef={wrapRef} placement={SIDE_PLACEMENT} ariaLabel={ariaLabel} portal>
        <div ref={panelRef} className={styles.panel}>
          <ColorPickerWithPresets
            value={shown}
            presets={PERF_OVERLAY_COLOR_PRESETS}
            onPreview={hex => store.set(draftKey, hex)}
            onCommit={hex => { store.clear(draftKey); onCommit(hex); }}
            allowCustom
            pickerPortal
            pickerPlacement={SIDE_PLACEMENT}
          />
          {onReset && (
            <Button type="button" tone="ghost" size="sm" onClick={() => { onReset(); setOpen(false); }}>
              {t('settings.perfOverlay.item.colorReset')}
            </Button>
          )}
        </div>
      </Popover>
    </span>
  );
}
