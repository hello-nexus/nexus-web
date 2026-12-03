import { useRef, useState } from 'react';
import { Button } from '../../common/Button/Button';
import { ColorPickerWithPresets } from '../../common/ColorPickerWithPresets/ColorPickerWithPresets';
import { Popover } from '../../common/Popover/Popover';
import { useTranslation } from '../../../lib/i18n';
import { PERF_OVERLAY_COLOR_PRESETS } from './perfOverlayMetrics';
import styles from './PerfOverlayColorButton.module.scss';

interface ColorButtonProps {
  /** The color shown on the swatch: the item's own, or the overlay's when the item has none. */
  value: string;
  ariaLabel: string;
  onCommit: (hex: string) => void;
  /** Offers "use the overlay color" when set; for an item that carries its own color. */
  onReset?: (() => void) | undefined;
  disabled?: boolean;
}

/** A swatch that opens the shared preset-and-wheel color picker in a popover. */
export function PerfOverlayColorButton({ value, ariaLabel, onCommit, onReset, disabled }: ColorButtonProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement>(null);

  return (
    <span ref={wrapRef} className={styles.wrap}>
      <button
        type="button"
        className={styles.swatch}
        style={{ background: value }}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen(o => !o)}
      />
      <Popover open={open} onClose={() => setOpen(false)} anchorRef={wrapRef} placement="bottom-end" ariaLabel={ariaLabel} portal>
        <div className={styles.panel}>
          <ColorPickerWithPresets
            value={value}
            presets={PERF_OVERLAY_COLOR_PRESETS}
            onCommit={onCommit}
            allowCustom
            pickerPortal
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
