// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { INITIAL_STATE, clipboardValue, plainDisplay, pressKey, tapeOf, type CalcState } from './calculatorEngine';

const run = (keys: string, exact = true, from: CalcState = INITIAL_STATE) =>
  keys.split(' ').flatMap(k => (/^[\d.]{2,}$/.test(k) ? [...k] : [k])).reduce((s, k) => pressKey(s, k, exact), from);
const tape = (s: CalcState, fmt: 'dot' | 'comma' = 'dot') => {
  const { history, expression, value } = tapeOf(s, fmt, 'Fehler');
  return [history, expression, value];
};
const value = (keys: string) => tape(run(keys))[2];

describe('calculator function keys', () => {
  it('works the mockup: 1,250 × 12, then × 8%', () => {
    expect(tape(run('1250 x 12 = x 8 % ='))).toEqual(['1,250 × 12 = 15,000', '15,000 × 8%', '1,200']);
  });

  it.each([
    ['9 sqrt', '3'],
    ['2 sqrt square', '2'],
    ['12 square', '144'],
    ['5 +/- square', '25'],
    ['4 reciprocal', '0.25'],
    ['3 reciprocal reciprocal', '3'],
    ['50 %', '0.5'],
    ['100 + 10 % =', '110'],
    ['100 - 10 % =', '90'],
    ['200 / 50 % =', '400'],
    ['7 +/- x 3 =', '−21'],
    ['16 + 9 sqrt =', '19'],
    ['5 x 7 CE 2 =', '10'],
    ['5 x 78 DEL =', '35'],
    ['0.1 + 0.2 =', '0.3'],
    ['1 / 3 = x 3 =', '1'],
    ['0 +/- reciprocal', 'Fehler'],
    ['4 +/- sqrt', 'Fehler'],
    ['1 / 0 =', 'Fehler'],
    ['5 + 4 +/- sqrt', 'Fehler'],
  ])('%s shows %s', (keys, shown) => expect(value(keys)).toBe(shown));

  it('acts on the first number while an operator waits, and the next digits start the second', () => {
    expect(tape(run('9 + sqrt 5'))).toEqual(['', '√(9) + 5', '5']);
    expect(value('9 + sqrt 57 =')).toBe('60');
  });

  it('replaces a computed second number with the next digit', () => {
    expect(tape(run('5 + 9 sqrt 2'))).toEqual(['', '5 + 2', '2']);
  });

  it('writes how each number was made, and restarts from the value once that grows long', () => {
    expect(tape(run('9 sqrt'))[1]).toBe('√(9)');
    expect(tape(run('5 +/- square'))[1]).toBe('(−5)²');
    expect(tape(run('9 sqrt +/-'))[1]).toBe('−√(9)');
    expect(tape(run('8 % sqrt'))[1]).toBe('√(8%)');
    expect(tape(run('2 square square square square square'))[1].length).toBeLessThan(20);
  });

  it('starts fresh after an error', () => {
    expect(value('1 / 0 = 7')).toBe('7');
    expect(value('1 / 0 = + 7')).toBe('7');
    expect(value('1 / 0 = CE')).toBe('0');
  });

  it('CE keeps the calculation and the history, AC clears both', () => {
    expect(tape(run('2 + 3 = x 4 CE'))).toEqual(['2 + 3 = 5', '5 × 0', '0']);
    expect(tape(run('2 + 3 = x 4 AC'))).toEqual(['', '', '0']);
  });

  it('backspace edits the digits on show, not the hidden ones', () => {
    expect(value('2 / 3 = DEL')).toBe('0.666666666');
    expect(value('5 +/- DEL')).toBe('0');
    expect(value('123456789 x 999 = DEL')).toBe('12,333,333,221');
    expect(value('99999999 x 99999999 = DEL')).toBe('0');
    expect(value('0.0000005 DEL')).toBe('0.000000');
  });
});

describe.each([['new sizes', true], ['4x2 and 4x4', false]] as const)('percent key at the %s', (_, exact) => {
  const shown = (keys: string) => {
    const s = run(keys, exact);
    return exact ? tape(s)[2] : plainDisplay(s);
  };

  it.each([
    ['100 + 10 % =', '110'],
    ['100 - 10 % =', '90'],
    ['200 x 10 % =', '20'],
    ['200 / 10 % =', exact ? '2,000' : '2000'],
    ['50 %', '0.5'],
    ['15000 x 8 % =', exact ? '1,200' : '1200'],
    ['50 % %', '0.005'],
    ['100 + 10 % % =', '110'],
    ['100 + 10 = %', '1.1'],
    ['100 + 10 = % x 2 =', '2.2'],
    ['100 + 10 % = 5', '5'],
  ])('%s shows %s', (keys, value) => expect(shown(keys)).toBe(value));
});

describe('calculator edits while an operator waits', () => {
  it('lets the operator change once the second number is deleted', () => {
    expect(tape(run('8 / 4 DEL +'))).toEqual(['', '8 +', '8']);
    expect(value('8 / 4 DEL + 2 =')).toBe('10');
  });

  it('writes a second number so the line reads as calculated', () => {
    expect(tape(run('8 / 4 reciprocal ='))).toEqual(['', '8 ÷ (1/4)', '32']);
    expect(tape(run('5 +/- % +/-'))).toEqual(['', '5%', '0.05']);
  });
});

describe('calculator number formatting', () => {
  it('keeps what is being typed and groups it', () => {
    expect(value('1234567.50')).toBe('1,234,567.50');
    expect(value('5 .')).toBe('5.');
  });

  it('uses the chosen separators', () => {
    expect(tape(run('1250.5 x 1000 ='), 'comma')).toEqual(['', '1.250,5 × 1.000', '1.250.500']);
  });

  it('shortens very large and very small results', () => {
    expect(value('123456789 x 987654321 =')).toBe('1.21933E17');
    expect(value('1 / 987654321 =')).toBe('1.0125E−9');
  });
});

describe('4x2 and 4x4 rules', () => {
  const plain = (keys: string) => plainDisplay(run(keys, false));

  it('round every step to the display', () => {
    expect(plain('1 / 3 =')).toBe('0.3333333');
    expect(plain('1 / 3 = x 3 =')).toBe('0.9999999');
    expect(plain('2 / 3 = %')).toBe('0.0066667');
    expect(plain('2 / 3 = % x 3 =')).toBe('0.0200001');
  });

  it('keep the exponent of a long negative result', () => {
    expect(plain('123456789 +/- x 1000 =')).toBe('-1.23e+11');
  });

  it('never show a whole number with digits missing', () => {
    expect(plain('123456789 +/-')).toBe('-1.235e+8');
    expect(plain('123456789 +/- DEL')).toBe('-12345678');
  });

  it('start a new number with the decimal point, and clear an error', () => {
    expect(plain('5 + 3 = . 5')).toBe('0.5');
    expect(plain('1 / 0 = DEL + 2 =')).toBe('2');
  });

  it('edit what they show after a resize', () => {
    expect(plainDisplay(run('DEL', false, run('1 / 3 =')))).toBe('0.333333');
    expect(tape(run('DEL 7', false, run('5 + 9 sqrt')))).toEqual(['', '5 + 7', '7']);
  });

  it('show a full-precision result carried over from another size', () => {
    expect(plainDisplay(run('123456789 x 987654321 ='))).toBe('1.219e+17');
    expect(plainDisplay(run('1 / 3 ='))).toBe('0.3333333');
  });
});

describe('calculator clipboard value', () => {
  it.each([
    ['1250 x 12 =', 'dot', '15000'],
    ['1234.5 +/-', 'comma', '-1234,5'],
    ['12.50', 'dot', '12.50'],
    ['99999999 x 99999999 =', 'dot', '1E16'],
  ] as const)('copies %s as shown, minus the grouping (%s)', (keys, fmt, copied) => {
    expect(clipboardValue(run(keys), fmt)).toBe(copied);
  });

  it('copies the plain display at 4x2 and 4x4', () => {
    expect(clipboardValue(run('5 +/- x 3 =', false), null)).toBe('-15');
  });

  it('copies nothing for an error', () => {
    expect(clipboardValue(run('1 / 0 ='), 'dot')).toBe('');
    expect(clipboardValue(run('1 / 0 =', false), null)).toBe('');
  });
});
