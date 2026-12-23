import { sizeToSpan } from '../../engine/grid';
import type { PanelWidgetSize } from '../../types';

export interface CalculatorLayout {
  /** The display sits left of the keys rather than above them. */
  side: boolean;
  cols: number;
  /** Key ids in reading order, `cols` to a row. */
  keys: readonly string[];
}

const FULL_WIDE = {
  cols: 6,
  keys: [
    'sqrt', 'AC', '7', '8', '9', '/',
    'square', 'CE', '4', '5', '6', 'x',
    'reciprocal', 'DEL', '1', '2', '3', '-',
    '%', '+/-', '0', '.', '=', '+',
  ],
};
const FULL_TALL = {
  cols: 4,
  keys: [
    'sqrt', 'square', 'reciprocal', '%',
    'AC', 'CE', 'DEL', '/',
    '7', '8', '9', 'x',
    '4', '5', '6', '-',
    '1', '2', '3', '+',
    '+/-', '0', '.', '=',
  ],
};
const BASIC_WIDE = {
  cols: 5,
  keys: ['AC', '7', '8', '9', '/', 'DEL', '4', '5', '6', 'x', '+/-', '1', '2', '3', '-', '%', '0', '.', '=', '+'],
};

/** The layout for any span from 4x2 up but 4x2 and 4x4, which keep their own; those return null. */
export function adaptiveLayout(size: PanelWidgetSize): CalculatorLayout | null {
  if (size === '4x2' || size === '4x4') return null;
  const { cols, rows } = sizeToSpan(size);
  if (cols >= 5 && cols >= rows * 2) return { side: true, ...FULL_WIDE };
  // 4x3 drops the extra functions.
  if (cols <= 4 && rows <= 3) return { side: false, ...BASIC_WIDE };
  return { side: false, ...(cols >= rows ? FULL_WIDE : FULL_TALL) };
}
