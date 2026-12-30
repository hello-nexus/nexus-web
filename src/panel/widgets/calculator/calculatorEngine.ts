import { formatNumber, type NumberFormat } from '../../../lib/units';

export const MAX_DIGITS = 9;
export const ERROR = 'Error';
export const OPERATOR_SYMBOL: Record<string, string> = { '+': '+', '-': '−', x: '×', '/': '÷' };

/** A number as the expression writes it: the raw value, wrapped by the functions applied to it. */
export interface Term { raw: string; pre?: string; post?: string }

interface Calculation { a: Term; op: string; b: Term; result: string }

export interface CalcState {
  operand: string;
  operandTerm: Term | null;
  operator: string | null;
  second: string;
  secondTerm: Term | null;
  /** The number on show was computed, so the next digit replaces it. */
  settled: boolean;
  /** The last two finished calculations, oldest first. */
  calcs: Calculation[];
}

export const INITIAL_STATE: CalcState = {
  operand: '0', operandTerm: null, operator: null, second: '', secondTerm: null, settled: false, calcs: [],
};

/** Rounds to what the 4x2 and 4x4 display holds; those sizes also carry the rounded number forward. */
export function formatResult(n: number): string {
  const s = String(n);
  if (s.length <= MAX_DIGITS) return s;
  // Try fixed precision, trimming trailing zeros
  for (let d = MAX_DIGITS - 2; d >= 0; d--) {
    const fixed = n.toFixed(d);
    if (fixed.length <= MAX_DIGITS) return fixed;
  }
  // Fall back to exponential, dropping digits until it fits
  for (let p = 4; p > 1; p--) {
    const exp = n.toPrecision(p);
    if (exp.length <= MAX_DIGITS) return exp;
  }
  return n.toPrecision(1);
}

/** Full precision minus binary noise, so 0.1 + 0.2 is 0.3. */
function exactResult(n: number): string {
  return Number.isFinite(n) ? String(Number(n.toPrecision(15))) : ERROR;
}

function evaluate(a: string, op: string, b: string, exact: boolean): string {
  const n1 = parseFloat(a);
  const n2 = parseFloat(b);
  const settle = exact ? exactResult : formatResult;
  switch (op) {
    case '+': return settle(n1 + n2);
    case '-': return settle(n1 - n2);
    case 'x': return settle(n1 * n2);
    case '/': return n2 === 0 ? ERROR : settle(n1 / n2);
    default: return b;
  }
}

const digitCount = (s: string) => s.replace('-', '').replace('.', '').length;

/** Replaces the number on show: the second operand once it has begun, else the first. */
function withEntry(s: CalcState, value: string, term: Term | null, settled: boolean): CalcState {
  return s.operator && s.second
    ? { ...s, second: value, secondTerm: term, settled }
    : { ...s, operand: value, operandTerm: term, settled: settled && !s.operator };
}

function finish(s: CalcState, exact: boolean, next: string | null): CalcState {
  if (!s.operator || !s.second) return s;
  const result = evaluate(s.operand, s.operator, s.second, exact);
  const calc = { a: s.operandTerm ?? { raw: s.operand }, op: s.operator, b: s.secondTerm ?? { raw: s.second }, result };
  const operator = result === ERROR ? null : next;
  return { ...INITIAL_STATE, operand: result, operator, settled: operator === null, calcs: [...s.calcs.slice(-1), calc] };
}

// Past this many wrapper characters a term restarts from its value, which keeps the expression short.
const MAX_WRAPPER = 6;

function wrapTerm(term: Term, value: string, fn: string): Term {
  const { raw, pre = '', post = '' } = (term.pre ?? '').length + (term.post ?? '').length > MAX_WRAPPER ? { raw: value } : term;
  const group = pre || post || raw.startsWith('-');
  const [open, close] = group ? [`(${pre}`, `${post})`] : ['', ''];
  switch (fn) {
    case 'sqrt': return { raw, pre: `√${open || '('}`, post: close || ')' };
    case 'square': return { raw, pre: open, post: `${close}²` };
    case 'reciprocal': return { raw, pre: `1/${open}`, post: close };
    default: return { raw, pre: pre || post ? open : '', post: `${pre || post ? close : ''}%` };
  }
}

function applyFunction(s: CalcState, fn: string, exact: boolean): CalcState {
  const onSecond = Boolean(s.operator && s.second);
  const value = onSecond ? s.second : s.operand;
  if (value === ERROR) return s;
  const n = parseFloat(value);
  let out: number;
  switch (fn) {
    case 'sqrt': out = Math.sqrt(n); break;
    case 'square': out = n * n; break;
    case 'reciprocal': out = 1 / n; break;
    // After + or − a percentage is a share of the first number: 100 + 10% is 110.
    default: out = onSecond && (s.operator === '+' || s.operator === '-') ? parseFloat(s.operand) * n / 100 : n / 100;
  }
  const result = (exact ? exactResult : formatResult)(out);
  const term = wrapTerm((onSecond ? s.secondTerm : s.operandTerm) ?? { raw: value }, value, fn);
  if (result !== ERROR) return withEntry(s, result, term, true);
  if (!onSecond) return { ...s, operand: ERROR, operandTerm: term, operator: null, settled: true };
  const calc = { a: s.operandTerm ?? { raw: s.operand }, op: s.operator!, b: term, result: ERROR };
  return { ...INITIAL_STATE, operand: ERROR, settled: true, calcs: [...s.calcs.slice(-1), calc] };
}

const negateRaw = (raw: string) => (raw.startsWith('-') ? raw.slice(1) : raw === '0' ? raw : `-${raw}`);

function negateTerm(term: Term): Term {
  const { raw, pre = '' } = term;
  if (pre.startsWith('−')) return { ...term, pre: pre.slice(1) };
  return !pre && raw.startsWith('-') ? { ...term, raw: raw.slice(1) } : { ...term, pre: `−${pre}` };
}

function negate(s: CalcState): CalcState {
  const onSecond = Boolean(s.operator && s.second);
  const value = onSecond ? s.second : s.operand;
  if (value === ERROR) return s;
  const term = onSecond ? s.secondTerm : s.operandTerm;
  return withEntry(s, negateRaw(value), term && (term.pre || term.post) ? negateTerm(term) : null, s.settled);
}

/** The significant digits a computed number shows. */
const digitsShown = (n: number) => (Number.isInteger(n) ? 12 : 10);
/** Too large or too small for plain digits. */
const showsExponent = (n: number) => Math.abs(n) >= 1e12 || (n !== 0 && Math.abs(n) < 1e-6);

/** The digits a backspace edits: the ones on show, never those a rounded display hides. Empty when it shows none. */
function editableDigits(s: CalcState, value: string, exact: boolean): string {
  const n = Number(value);
  if (Number.isNaN(n)) return '';
  if (!exact) {
    const shown = plainDisplay(s);
    if (!shown.includes('e')) return shown;
    return value.includes('e') ? '' : value.split('.')[0];
  }
  if (!s.settled && !value.includes('e')) return value;
  return showsExponent(n) ? '' : String(Number(n.toPrecision(digitsShown(n))));
}

function backspace(s: CalcState, exact: boolean): CalcState {
  if (s.operator && !s.second) return s;
  const rest = editableDigits(s, s.operator ? s.second : s.operand, exact).slice(0, -1);
  if (rest !== '' && rest !== '-' && rest !== '-0') return withEntry(s, rest, null, false);
  // An emptied second number is not a 0, so the operator can still change.
  return s.operator ? { ...s, second: '', secondTerm: null, settled: false } : withEntry(s, '0', null, false);
}

/**
 * One key press. `exact` is off at 4x2 and 4x4, which round every step to their display; the other sizes keep
 * full precision.
 */
export function pressKey(s: CalcState, key: string, exact: boolean): CalcState {
  if (/^\d$/.test(key)) {
    if (s.settled || (!s.operator && s.operand === ERROR)) return withEntry(s, key, null, false);
    const value = s.operator ? s.second : s.operand;
    if (digitCount(value) >= MAX_DIGITS) return s;
    const next = value === '0' ? key : value + key;
    return s.operator ? { ...s, second: next, secondTerm: null } : { ...s, operand: next, operandTerm: null };
  }
  switch (key) {
    case '.': {
      if (s.settled) return withEntry(s, '0.', null, false);
      const value = s.operator ? s.second : s.operand;
      if (value.includes('.')) return s;
      const next = value === '' ? '0.' : `${value}.`;
      return s.operator ? { ...s, second: next } : { ...s, operand: next };
    }
    case '+': case '-': case 'x': case '/':
      if (s.operand === ERROR) return s;
      if (s.operator && s.second) return finish(s, exact, key);
      return { ...s, operator: key, second: '', secondTerm: null, settled: false };
    case '=': return finish(s, exact, null);
    case 'AC': return INITIAL_STATE;
    case 'CE':
      return s.operator
        ? { ...s, second: '0', secondTerm: null, settled: false }
        : { ...s, operand: '0', operandTerm: null, settled: false };
    case 'DEL': return backspace(s, exact);
    case '+/-': return negate(s);
    case '%': case 'sqrt': case 'square': case 'reciprocal': return applyFunction(s, key === '%' ? 'percent' : key, exact);
    default: return s;
  }
}

const MINUS = '−';
const minus = (text: string) => text.replace(/-/g, MINUS);

/** A computed number with the user's separators; very large and very small ones shorten to an exponent. */
function formatValue(raw: string, fmt: NumberFormat, error: string): string {
  if (raw === ERROR) return error;
  const n = Number(raw);
  if (showsExponent(n)) return minus(formatNumber(n, fmt, { notation: 'scientific', maximumFractionDigits: 5 }));
  return minus(formatNumber(n, fmt, { maximumSignificantDigits: digitsShown(n) }));
}

export function decimalSeparator(fmt: NumberFormat): string {
  return formatNumber(1.5, fmt).charAt(1);
}

/** A number still being typed: grouped, with its decimal point and trailing zeros kept. */
function formatTyped(raw: string, fmt: NumberFormat): string {
  const [int, fraction] = raw.split('.');
  return minus(formatNumber(Number(int), fmt)) + (fraction === undefined ? '' : decimalSeparator(fmt) + fraction);
}

/** The 4x2 and 4x4 display: the plain digits, with decimals cut and long whole numbers shortened to what it holds. */
export function plainDisplay(s: CalcState): string {
  const shown = s.second || s.operand;
  if (shown.length <= MAX_DIGITS) return shown;
  return shown.includes('e') || shown.split('.')[0].length > MAX_DIGITS ? formatResult(Number(shown)) : shown.slice(0, MAX_DIGITS);
}

export interface Tape { history: string; expression: string; value: string }

/** The three display lines: the past calculation, the current expression, and the number on show. */
export function tapeOf(s: CalcState, fmt: NumberFormat, error: string): Tape {
  const term = ({ raw, pre = '', post = '' }: Term) => `${pre}${formatValue(raw, fmt, error)}${post}`;
  const operation = (a: Term, op: string, b: Term | null) => {
    const right = b ? term(b) : '';
    const group = right.startsWith(MINUS) || (op === '/' && b?.pre?.startsWith('1/'));
    return `${term(a)} ${OPERATOR_SYMBOL[op]}${right && ` ${group ? `(${right})` : right}`}`;
  };
  const last = s.calcs.at(-1);
  // ±, backspace and the functions change a result in place, after which its calculation moves up to history.
  const showingResult = !s.operator && s.settled && !s.operandTerm && s.operand === last?.result;
  const past = showingResult ? s.calcs.at(-2) : last;
  const shown = s.second || s.operand;
  const typed = !s.settled && !shown.includes('e') && shown !== ERROR && !(s.operator && !s.second);

  let expression = '';
  if (s.operator) expression = operation(s.operandTerm ?? { raw: s.operand }, s.operator, s.second ? s.secondTerm ?? { raw: s.second } : null);
  else if (s.operandTerm) expression = term(s.operandTerm);
  else if (showingResult && last) expression = operation(last.a, last.op, last.b);

  return {
    history: past ? `${operation(past.a, past.op, past.b)} = ${formatValue(past.result, fmt, error)}` : '',
    expression,
    value: typed ? formatTyped(shown, fmt) : formatValue(shown, fmt, error),
  };
}

/** The number on show as the clipboard gets it: as displayed at this size, minus grouping, with an ASCII minus; empty for an error. */
export function clipboardValue(s: CalcState, fmt: NumberFormat | null): string {
  if ((s.second || s.operand) === ERROR) return '';
  if (!fmt) return plainDisplay(s);
  const decimal = decimalSeparator(fmt);
  return [...tapeOf(s, fmt, ERROR).value.replace(/−/g, '-')].filter(c => c === decimal || /[0-9eE+-]/.test(c)).join('');
}
