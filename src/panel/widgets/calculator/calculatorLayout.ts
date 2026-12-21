import { sizeToSpan } from '../../engine/grid';
import type { PanelWidgetSize } from '../../types';

export interface CalculatorLayout {
  /** The display sits left of the keys rather than above them. */
  side: boolean;
  /** The past calculation and the current expression show above the number. */
  tape: boolean;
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
const BASIC_TALL = {
  cols: 4,
  keys: ['AC', '+/-', '%', '/', '7', '8', '9', 'x', '4', '5', '6', '-', '1', '2', '3', '+', 'DEL', '0', '.', '='],
};
const SHORT = {
  cols: 6,
  keys: ['7', '8', '9', '/', 'x', 'AC', '4', '5', '6', '-', '+', 'DEL', '1', '2', '3', '0', '.', '='],
};

/** The layout for any span but 4x2 and 4x4, which keep their own; those return null. */
export function adaptiveLayout(size: PanelWidgetSize): CalculatorLayout | null {
  if (size === '4x2' || size === '4x4') return null;
  const { cols, rows } = sizeToSpan(size);
  if (cols >= 5 && cols >= rows * 2) return { side: true, tape: true, ...FULL_WIDE };
  if (rows <= 2) return { side: false, tape: false, ...SHORT };
  // Up to 4x4 the extra functions drop out; below eight cells the history does too.
  if (cols <= 4 && rows <= 4) return { side: false, tape: cols * rows >= 8, ...(cols >= rows ? BASIC_WIDE : BASIC_TALL) };
  return { side: false, tape: true, ...(cols >= rows ? FULL_WIDE : FULL_TALL) };
}
