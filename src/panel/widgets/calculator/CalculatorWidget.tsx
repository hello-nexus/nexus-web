import { useState, type CSSProperties, type ReactNode } from 'react';
import { Delete } from 'lucide-react';
import { useTranslation } from '../../../lib/i18n';
import { useUnitPrefs } from '../../../hooks/useUiSettings';
import { FitLine } from '../common/FitLine';
import type { WidgetProps } from '../types';
import { INITIAL_STATE, OPERATOR_SYMBOL, decimalSeparator, plainDisplay, pressKey, tapeOf } from './calculatorEngine';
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

const EXTRA_FUNCTIONS: CalculatorKey[] = [
  { id: 'sqrt', label: '√x', cls: styles.btnFunc },
  { id: 'square', label: <span>x<sup>2</sup></span>, ariaLabel: 'x²', cls: styles.btnFunc },
  { id: 'reciprocal', label: '1/x', cls: styles.btnFunc },
  { id: 'CE', label: 'CE', cls: styles.btnFunc },
];

export function CalculatorWidget({ widget }: WidgetProps) {
  const { t } = useTranslation();
  const { numberFormat } = useUnitPrefs();
  const [state, setState] = useState(INITIAL_STATE);
  const layout = adaptiveLayout(widget.size);
  const press = (key: string) => setState(prev => pressKey(prev, key, layout !== null));
  const armed = state.second ? null : state.operator;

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
        data-tape={layout.tape ? '' : undefined}
        style={{ '--calc-cols': layout.cols, '--calc-rows': layout.keys.length / layout.cols } as CSSProperties}
      >
        <div className={styles.tape}>
          {layout.tape && <FitLine className={styles.history} align="end" text={tape.history} />}
          {layout.tape && <FitLine className={styles.expression} align="end" text={tape.expression} />}
          <FitLine className={styles.value} align="end" text={tape.value} />
        </div>
        <div className={styles.keys}>{renderKeys(layout.keys)}</div>
      </div>
    );
  }

  const display = (
    <div className={styles.display}>
      <span className={styles.displayText}>{plainDisplay(state)}</span>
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
