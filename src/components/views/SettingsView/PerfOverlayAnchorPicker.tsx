import { useRef, type KeyboardEvent } from 'react';
import type { PerfOverlayCorner } from '../../../api/perfOverlay';
import { HoverTooltip } from '../../common/HoverTooltip/HoverTooltip';
import { useTranslation } from '../../../lib/i18n';
import { nextAnchor, PERF_OVERLAY_CORNERS } from './perfOverlayMetrics';
import styles from './PerfOverlayModal.module.scss';

interface AnchorPickerProps {
  value: PerfOverlayCorner;
  label: string;
  disabled: boolean;
  onChange: (corner: PerfOverlayCorner) => void;
}

/** Six anchors on a miniature screen, as a radio group: one tab stop, arrow keys move the choice across the grid. */
export function PerfOverlayAnchorPicker({ value, label, disabled, onChange }: AnchorPickerProps) {
  const { t } = useTranslation();
  const refs = useRef(new Map<PerfOverlayCorner, HTMLButtonElement>());

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const next = nextAnchor(value, e.key);
    if (!next) return;
    e.preventDefault();
    if (next === value) return;
    onChange(next);
    refs.current.get(next)?.focus();
  };

  return (
    <div className={styles.anchorScreen} role="radiogroup" aria-label={label}>
      {PERF_OVERLAY_CORNERS.map(c => (
        <HoverTooltip key={c.value} body={t(c.labelKey)} side="top">
          <button
            ref={el => { if (el) refs.current.set(c.value, el); else refs.current.delete(c.value); }}
            type="button"
            role="radio"
            className={styles.anchor}
            data-anchor={c.value}
            aria-checked={value === c.value}
            aria-label={t(c.labelKey)}
            tabIndex={value === c.value ? 0 : -1}
            disabled={disabled}
            onClick={() => onChange(c.value)}
            onKeyDown={onKeyDown}
          />
        </HoverTooltip>
      ))}
    </div>
  );
}
