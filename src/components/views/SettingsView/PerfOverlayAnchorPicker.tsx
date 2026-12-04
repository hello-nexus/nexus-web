import { useRef, type CSSProperties, type KeyboardEvent } from 'react';
import type { PerfOverlayCorner, PerfOverlayState } from '../../../api/perfOverlay';
import { HoverTooltip } from '../../common/HoverTooltip/HoverTooltip';
import { useTranslation } from '../../../lib/i18n';
import { applyDrafts, useDrafts, type PerfOverlayDrafts } from './perfOverlayDrafts';
import type { SensorInfo } from './perfOverlayPreviewModel';
import { nextAnchor, presetFieldsOf, PERF_OVERLAY_CORNERS, usesHorizontalOffset } from './perfOverlayMetrics';
import { PerfOverlayView } from './PerfOverlayPreview';
import styles from './PerfOverlayModal.module.scss';

/** The screen the map stands for, px. The map, the overlay on it and its offsets all shrink by one factor. */
const REFERENCE_WIDTH = 1920;
const MAP_WIDTH = 330;
const MAP_HEIGHT = 186;
const MAP_FACTOR = MAP_WIDTH / REFERENCE_WIDTH;

interface AnchorPickerProps {
  state: PerfOverlayState;
  store: PerfOverlayDrafts;
  sensors: SensorInfo;
  label: string;
  disabled: boolean;
  onChange: (corner: PerfOverlayCorner) => void;
}

/**
 * A miniature display with the overlay on it, drawn to scale, and six anchor buttons over it as a radio group:
 * one tab stop, arrow keys move the choice across the grid. Offsets and the size slider move the overlay on the map.
 */
export function PerfOverlayAnchorPicker({ state, store, sensors, label, disabled, onChange }: AnchorPickerProps) {
  const { t } = useTranslation();
  const refs = useRef(new Map<PerfOverlayCorner, HTMLButtonElement>());
  const view = applyDrafts(state, useDrafts(store));
  const corner = state.corner;

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const next = nextAnchor(corner, e.key);
    if (!next) return;
    e.preventDefault();
    if (next === corner) return;
    onChange(next);
    refs.current.get(next)?.focus();
  };

  const scale = view.scalePercent / 100;
  const k = MAP_FACTOR * scale;
  const centered = corner.endsWith('center');
  const vertical = corner.startsWith('top') ? 'top' : 'bottom';
  const horizontal = corner.endsWith('left') ? 'left' : 'right';
  const overlayStyle: CSSProperties = {
    [vertical]: view.offsetY * k,
    ...(centered ? { left: '50%' } : { [horizontal]: (usesHorizontalOffset(corner) ? view.offsetX : 0) * k }),
    transformOrigin: `${vertical} ${centered ? 'center' : horizontal}`,
    transform: `${centered ? 'translateX(-50%) ' : ''}scale(${k})`,
  };

  return (
    <div className={styles.anchorScreen} style={{ width: MAP_WIDTH, height: MAP_HEIGHT }} role="radiogroup" aria-label={label}>
      <div className={styles.mapOverlay} style={overlayStyle}>
        <PerfOverlayView look={presetFieldsOf(view)} sensors={sensors} />
      </div>
      {PERF_OVERLAY_CORNERS.map(c => (
        <HoverTooltip key={c.value} body={t(c.labelKey)} side="top">
          <button
            ref={el => { if (el) refs.current.set(c.value, el); else refs.current.delete(c.value); }}
            type="button"
            role="radio"
            className={styles.anchor}
            data-anchor={c.value}
            aria-checked={corner === c.value}
            aria-label={t(c.labelKey)}
            tabIndex={corner === c.value ? 0 : -1}
            disabled={disabled}
            onClick={() => onChange(c.value)}
            onKeyDown={onKeyDown}
          />
        </HoverTooltip>
      ))}
    </div>
  );
}
