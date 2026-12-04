import { useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { useTranslation } from '../../../lib/i18n';
import {
  clampUnit,
  scalePanelMetric,
  tryxFontCssStyle,
  tryxOverlayJustifyStyle,
  tryxOverlayPreviewValue,
  TRYX_LABEL_FONT_PANEL_PX,
  TRYX_LABEL_OFFSET_PANEL_PX,
  TRYX_VALUE_FONT_PANEL_PX,
  type TryxClockPreviewContext,
  type TryxOverlayValue,
  type TryxSensorsByGroup,
} from './tryxOverlayUtils';
import styles from './TryxDevicePage.module.scss';

const KEYBOARD_STEP = 0.01;

/**
 * The overlay's stats drawn over a preview surface, shared by the full-screen preview and each split half.
 * `containerRef` is the surface whose bounds the 0..1 positions and the drag clamp are relative to.
 * `interaction`: 'full' drags by pointer or arrow keys, 'pointer' drags by pointer only, 'none' is read-only.
 */
export function TryxOverlayStats({ value, onChange, containerRef, previewHeightPx, sensorsByGroup, wholeNumbers, clock, interaction }: {
  value: TryxOverlayValue;
  onChange: (next: TryxOverlayValue) => void;
  containerRef: RefObject<HTMLElement | null>;
  previewHeightPx: number;
  sensorsByGroup: TryxSensorsByGroup;
  wholeNumbers: boolean;
  clock: TryxClockPreviewContext;
  interaction: 'full' | 'pointer' | 'none';
}) {
  const { t } = useTranslation();
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const dragRef = useRef<{ index: number; startPx: number; startPy: number; startX: number; startY: number } | null>(null);
  const { items } = value;

  const percentIn = (e: { clientX: number; clientY: number }) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
    return { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height };
  };

  // A drag or key move frees the layout, so it always leaves docked mode.
  const moveItem = (index: number, x: number, y: number) => {
    onChange({ ...value, docked: false, items: items.map((it, i) => (i === index ? { ...it, x, y } : it)) });
  };

  const handlePointerDown = (index: number, e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = percentIn(e);
    dragRef.current = { index, startPx: p.x, startPy: p.y, startX: items[index].x, startY: items[index].y };
    setDraggingIndex(index);
  };

  const handlePointerMove = (index: number, e: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.index !== index) return;
    const p = percentIn(e);
    moveItem(index, clampUnit(drag.startX + (p.x - drag.startPx)), clampUnit(drag.startY + (p.y - drag.startPy)));
  };

  const handlePointerEnd = () => {
    dragRef.current = null;
    setDraggingIndex(null);
  };

  const handleKeyDown = (index: number, e: KeyboardEvent<HTMLDivElement>) => {
    let dx = 0, dy = 0;
    switch (e.key) {
      case 'ArrowLeft': dx = -KEYBOARD_STEP; break;
      case 'ArrowRight': dx = KEYBOARD_STEP; break;
      case 'ArrowUp': dy = -KEYBOARD_STEP; break;
      case 'ArrowDown': dy = KEYBOARD_STEP; break;
      default: return;
    }
    e.preventDefault();
    moveItem(index, clampUnit(items[index].x + dx), clampUnit(items[index].y + dy));
  };

  const fontStyle = tryxFontCssStyle(value.font);
  const justify = tryxOverlayJustifyStyle(value.align);
  const valueFontPx = scalePanelMetric(TRYX_VALUE_FONT_PANEL_PX, value.size, previewHeightPx);
  const labelFontPx = scalePanelMetric(TRYX_LABEL_FONT_PANEL_PX, value.size, previewHeightPx);
  const labelTopPx = scalePanelMetric(TRYX_LABEL_OFFSET_PANEL_PX, value.size, previewHeightPx);
  const pointer = interaction !== 'none';
  const keyboard = interaction === 'full';

  return (
    <>
      {items.map((item, i) => {
        if (!item.enabled) return null;
        const text = tryxOverlayPreviewValue(item.device, item.sensorId, item.sensorType, sensorsByGroup, wholeNumbers, clock);
        return (
          <div
            key={i}
            role={keyboard ? 'button' : undefined}
            tabIndex={keyboard ? 0 : undefined}
            className={styles.previewStat}
            style={{ left: `${item.x * 100}%`, top: `${item.y * 100}%` }}
            aria-label={keyboard ? t('devices.tryx.overlayDragAria', { stat: item.label || text }) : undefined}
            aria-pressed={keyboard ? draggingIndex === i : undefined}
            onPointerDown={pointer ? e => handlePointerDown(i, e) : undefined}
            onPointerMove={pointer ? e => handlePointerMove(i, e) : undefined}
            onPointerUp={pointer ? handlePointerEnd : undefined}
            onPointerCancel={pointer ? handlePointerEnd : undefined}
            onKeyDown={keyboard ? e => handleKeyDown(i, e) : undefined}
          >
            <span
              className={styles.previewValue}
              style={{ ...fontStyle, ...justify, fontSize: `${valueFontPx}px`, color: value.color }}
            >
              {text}
            </span>
            <span
              className={styles.previewLabel}
              style={{ ...fontStyle, ...justify, fontSize: `${labelFontPx}px`, top: `${labelTopPx}px`, color: value.color }}
            >
              {item.label}
            </span>
          </div>
        );
      })}
    </>
  );
}
