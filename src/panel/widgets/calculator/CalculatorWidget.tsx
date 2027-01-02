import { useEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import { Delete } from 'lucide-react';
import { HoverTooltip } from '../../../components/common/HoverTooltip/HoverTooltip';
import { copyWidgetText, type WidgetCopyRoute } from '../../../lib/clipboard';
import { useTranslation } from '../../../lib/i18n';
import { useUnitPrefs } from '../../../hooks/useUiSettings';
import { isHostKiosk } from '../../engine/kioskViewportReport';
import { isStreamedPanelSurface } from '../../types';
import { FitLine } from '../common/FitLine';
import { usePanelDisplayBound } from '../common/PanelDisplayBoundContext';
import { usePanelGlassSurface } from '../common/PanelGlassSurfaceContext';
import { usePanelPreview } from '../common/PanelPreviewContext';
import type { WidgetProps } from '../types';
import { INITIAL_STATE, OPERATOR_SYMBOL, clipboardValue, decimalSeparator, plainDisplay, pressKey, tapeOf } from './calculatorEngine';
import { adaptiveLayout } from './calculatorLayout';
import styles from './CalculatorWidget.module.scss';

// Key order for the 4x2 layout: functions under the display, keypad beside them.
const WIDE_FUNCTIONS = ['AC', 'DEL', '+/-', '%'];
const WIDE_KEYPAD = ['7', '8', '9', '/', '4', '5', '6', 'x', '1', '2', '3', '-', '0', '.', '=', '+'];

interface CalculatorKey {
  id: string;
  label: ReactNode;
  ariaLabel?: string;
  cls: string;
}

const COPIED_MS = 1500;

const EXTRA_FUNCTIONS: CalculatorKey[] = [
  { id: 'sqrt', label: '√x', cls: styles.btnFunc },
  { id: 'square', label: <span>x<sup>2</sup></span>, ariaLabel: 'x²', cls: styles.btnFunc },
  { id: 'reciprocal', label: '1/x', cls: styles.btnFunc },
  { id: 'CE', label: 'CE', cls: styles.btnFunc },
];

export function CalculatorWidget({ widget, surface }: WidgetProps) {
  const { t } = useTranslation();
  const { numberFormat } = useUnitPrefs();
  const [state, setState] = useState(INITIAL_STATE);
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const preview = usePanelPreview();
  const glass = usePanelGlassSurface(surface);
  const displayBound = usePanelDisplayBound();
  const layout = adaptiveLayout(widget.size);
  const press = (key: string) => setState(prev => pressKey(prev, key, layout !== null));
  const armed = state.second ? null : state.operator;

  useEffect(() => () => clearTimeout(copiedTimer.current), []);

  const text = clipboardValue(state, layout ? numberFormat : null);
  const copyValue = async () => {
    if (preview || !text) return;
    // The Y70 kiosk URL carries no originX, so isHostKiosk sees only the monitor kiosks.
    const route: WidgetCopyRoute = glass != null && isStreamedPanelSurface(glass, displayBound) ? 'pc'
      : glass === 'y70' || isHostKiosk(window) ? 'pcFirst' : 'browser';
    if (!(await copyWidgetText(text, route))) return;
    setCopied(true);
    clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(false), COPIED_MS);
  };

  // The number on show is the copy target; the tooltip confirms only a copy that went through.
  const copyTarget = (className: string, content: ReactElement | string, shown: string) => (
    <HoverTooltip body={copied ? t('panel.calculator.copied') : undefined} show={copied} side="top">
      <button
        type="button"
        className={`${styles.copyTarget} ${className}`}
        aria-label={text ? t('panel.calculator.copyValue', { value: shown }) : undefined}
        onClick={() => void copyValue()}
      >
        {content}
      </button>
    </HoverTooltip>
  );

  const digit = (id: string): CalculatorKey => ({ id, label: id, cls: styles.btnNum });
  const operator = (id: string): CalculatorKey => ({ id, label: OPERATOR_SYMBOL[id], cls: armed === id ? styles.btnOpActive : styles.btnOp });
  const buttons: CalculatorKey[] = [
    { id: 'AC', label: 'AC', cls: styles.btnClear },
    { id: '+/-', label: '±', cls: styles.btnFunc },
    { id: '%', label: '%', cls: styles.btnFunc },
    operator('/'),
    ...['7', '8', '9'].map(digit),
    operator('x'),
    ...['4', '5', '6'].map(digit),
    operator('-'),
    ...['1', '2', '3'].map(digit),
    operator('+'),
    digit('0'),
    { id: '.', label: layout ? decimalSeparator(numberFormat) : '.', cls: styles.btnNum },
    { id: 'DEL', label: <Delete className={styles.btnIcon} aria-hidden />, ariaLabel: t('common.delete'), cls: styles.btnFunc },
    { id: '=', label: '=', cls: styles.btnEquals },
  ];

  const renderKey = ({ id, label, ariaLabel, cls }: CalculatorKey) => (
    <button
      key={id}
      type="button"
      className={cls}
      aria-label={ariaLabel}
      onClick={() => press(id)}
    >
      {label}
    </button>
  );

  const renderKeys = (ids: readonly string[]) =>
    ids.flatMap(id => [...buttons, ...EXTRA_FUNCTIONS].filter(button => button.id === id).map(renderKey));

  if (layout) {
    const tape = tapeOf(state, numberFormat, t('panel.calculator.error'));
    return (
      <div
        className={`${styles.adaptive} ${layout.side ? styles.beside : styles.above}`}
        style={{ '--calc-cols': layout.cols, '--calc-rows': layout.keys.length / layout.cols } as CSSProperties}
      >
        <div className={styles.tape}>
          <FitLine className={styles.history} align="end" text={tape.history} />
          <FitLine className={styles.expression} align="end" text={tape.expression} />
          {copyTarget(styles.value, <FitLine align="end" text={tape.value} />, tape.value)}
        </div>
        <div className={styles.keys}>{renderKeys(layout.keys)}</div>
      </div>
    );
  }

  const shown = plainDisplay(state);
  const display = (
    <div className={styles.display}>
      {copyTarget(styles.displayText, shown, shown)}
    </div>
  );

  if (widget.size === '4x2') {
    return (
      <div className={styles.wide}>
        <div className={styles.side}>
          {display}
          <div className={styles.functions}>{renderKeys(WIDE_FUNCTIONS)}</div>
        </div>
        <div className={styles.keypad}>{renderKeys(WIDE_KEYPAD)}</div>
      </div>
    );
  }

  return (
    <div className={styles.calculator}>
      {display}
      <div className={styles.grid}>{buttons.map(renderKey)}</div>
    </div>
  );
}

export default CalculatorWidget;
