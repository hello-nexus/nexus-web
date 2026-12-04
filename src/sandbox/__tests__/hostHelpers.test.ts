// @vitest-environment node
import { describe, it, expect } from 'vitest';
import {
  sliderFormatter, inputSanitizer, toggleKey, stringList, clampLines, infoRowTone,
  swatchColors, noticeLevel, oneOf, MAX_SWATCHES, MAX_LINES,
  chartUnitSuffix, chartValueFormatter, wantsAxisChart, toAxisSeries, barDomains, nullableRange, chartTicks, chartThresholds, chartBands,
  epochPair, silhouettePoints, parseIsoDay, toIsoDay, monthStartOf, monthOf, promptCharsetError, glideMs, animateMs,
  MAX_CHART_SERIES, MAX_CHART_POINTS, MAX_CHART_THRESHOLDS, MAX_CHART_BANDS, MAX_SILHOUETTE, GLIDE_MS, ANIMATE_MS,
} from '../ui/hostHelpers';

describe('sliderFormatter', () => {
  it('keeps the native readout when nothing is asked for', () => {
    expect(sliderFormatter(undefined, undefined)).toBeUndefined();
    expect(sliderFormatter('bogus', 5)).toBeUndefined();
  });
  it('formats each closed format with the unit suffix', () => {
    expect(sliderFormatter('percent', undefined)!(41.6)).toBe('42%');
    expect(sliderFormatter('int', ' ms')!(12.7)).toBe('13 ms');
    expect(sliderFormatter('decimal1', 'x')!(1.25)).toBe('1.3x');
    expect(sliderFormatter('decimal2', undefined)!(1.5)).toBe('1.50');
  });
  it('applies a lone unit to the plain value and caps its length', () => {
    expect(sliderFormatter(undefined, 'ms')!(7)).toBe('7ms');
    expect(sliderFormatter(undefined, 'abcdefghijkl')!(1)).toBe('1abcdefgh');
  });
});

describe('inputSanitizer', () => {
  it('has none for an unknown kind', () => {
    expect(inputSanitizer(undefined)).toBeUndefined();
    expect(inputSanitizer('regex')).toBeUndefined();
  });
  it('digits keeps digits only', () => {
    expect(inputSanitizer('digits')!('a1-2.3b')).toBe('123');
  });
  it('integer keeps one leading minus', () => {
    expect(inputSanitizer('integer')!('-4-5.6')).toBe('-456');
    expect(inputSanitizer('integer')!('7-')).toBe('7');
  });
  it('decimal keeps one dot', () => {
    expect(inputSanitizer('decimal')!('-1.2.3')).toBe('-1.23');
    expect(inputSanitizer('decimal')!('x.5')).toBe('.5');
  });
});

describe('toggleKey', () => {
  it('adds and removes a key and keeps option order', () => {
    const keys = ['a', 'b', 'c'];
    expect(toggleKey(keys, ['c'], 'a')).toEqual(['a', 'c']);
    expect(toggleKey(keys, ['a', 'c'], 'a')).toEqual(['c']);
  });
  it('drops keys that are not options', () => {
    expect(toggleKey(['a'], ['zzz'], 'a')).toEqual(['a']);
  });
});

describe('stringList, clampLines', () => {
  it('drops non-strings and caps the count and the length', () => {
    expect(stringList(['a', 1, 'b', null, 'c'], 2)).toEqual(['a', 'b']);
    expect(stringList('nope', 5)).toEqual([]);
    expect(stringList(['x'.repeat(900)], 1)[0].length).toBe(500);
  });
  it('clampLines wants a whole number of at least one and caps it', () => {
    expect(clampLines(0)).toBeUndefined();
    expect(clampLines(-2)).toBeUndefined();
    expect(clampLines(NaN)).toBeUndefined();
    expect(clampLines('3')).toBeUndefined();
    expect(clampLines(2.9)).toBe(2);
    expect(clampLines(500)).toBe(MAX_LINES);
  });
});

describe('infoRowTone, noticeLevel, oneOf', () => {
  it('maps contract tones onto the native row tones', () => {
    expect(infoRowTone('accent-glow')).toBe('accent');
    expect(infoRowTone('text-faded')).toBe('dim');
    expect(infoRowTone('good')).toBe('good');
    expect(infoRowTone('#ff0000')).toBe('default');
    expect(infoRowTone(undefined)).toBe('default');
  });
  it('noticeLevel falls back to info', () => {
    expect(noticeLevel('critical')).toBe('critical');
    expect(noticeLevel('loud')).toBe('info');
  });
  it('oneOf accepts only listed strings', () => {
    expect(oneOf('wide', ['default', 'wide'] as const)).toBe('wide');
    expect(oneOf('huge', ['default', 'wide'] as const)).toBeUndefined();
    expect(oneOf(3, ['a'] as const)).toBeUndefined();
  });
});

describe('swatchColors', () => {
  it('normalizes hex, greys an invalid entry in place, and caps the count', () => {
    expect(swatchColors(['#F80', 'red', '#102030'])).toEqual(['#ff8800', '#808080', '#102030']);
    expect(swatchColors(new Array(100).fill('#fff')).length).toBe(MAX_SWATCHES);
    expect(swatchColors('nope')).toEqual([]);
  });
  it('never forwards CSS riding on a colour', () => {
    expect(swatchColors(['#fff;background:url(x)'])).toEqual(['#808080']);
  });
});

describe('chart axis helpers', () => {
  it('names a unit token and caps a literal suffix', () => {
    expect(chartUnitSuffix('C')).toBe('\u00B0C');
    expect(chartUnitSuffix('RPM')).toBe(' RPM');
    expect(chartUnitSuffix('none')).toBe('');
    expect(chartUnitSuffix(' kWh')).toBe(' kWh');
    expect(chartUnitSuffix('x'.repeat(40))).toHaveLength(8);
    expect(chartUnitSuffix(5)).toBe('');
    expect(chartUnitSuffix('toString')).toBe('toString');
  });
  it('formats with decimals, drops trailing zeros and clamps decimals', () => {
    expect(chartValueFormatter('%', 1)(41.26)).toBe('41.3%');
    expect(chartValueFormatter('W', 0)(41.6)).toBe('42 W');
    expect(chartValueFormatter(undefined, undefined)(1.5)).toBe('1.5');
    expect(chartValueFormatter(undefined, 99)(1.123456789)).toBe('1.1235');
    expect(chartValueFormatter(undefined, -3)(2.7)).toBe('3');
  });
  it('asks for the axis chart only on axes or a bar mode', () => {
    expect(wantsAxisChart({ series: [{ values: [1] }] })).toBe(false);
    expect(wantsAxisChart({ axes: true })).toBe(true);
    expect(wantsAxisChart({ axes: 'yes' })).toBe(false);
    expect(wantsAxisChart({ mode: 'bar' })).toBe(true);
    expect(wantsAxisChart({ series: [{ values: [1], mode: 'bar' }] })).toBe(true);
    expect(wantsAxisChart({ legend: true, unit: 'C', thresholds: [] })).toBe(false);
  });
  it('narrows series: x or index, finite values only, sorted, capped', () => {
    const { series, hasX } = toAxisSeries([
      { values: [1, NaN, 3, 'x'], x: [30, 20, 10, 40], name: 'A', tone: 'good' },
      { values: [5, 6] },
      null,
      { values: 'no' },
    ], 'line', 'accent');
    expect(hasX).toBe(true);
    expect(series).toHaveLength(2);
    expect(series[0].points.map((p) => p.t)).toEqual([10, 30]);
    expect(series[0].points.map((p) => p.avg)).toEqual([3, 1]);
    expect(series[0].name).toBe('A');
    expect(series[1].points.map((p) => p.t)).toEqual([0, 1]);
    expect(series[1].name).toBe('2');
    expect(series[1].mode).toBe('line');
    const many = toAxisSeries(Array.from({ length: 50 }, () => ({ values: Array.from({ length: MAX_CHART_POINTS * 2 }, (_, i) => i) })), 'bar', undefined);
    expect(many.series).toHaveLength(MAX_CHART_SERIES);
    expect(many.series[0].points).toHaveLength(MAX_CHART_POINTS);
    expect(many.series[0].mode).toBe('bar');
    expect(toAxisSeries('x', 'line', undefined)).toEqual({ series: [], hasX: false });
  });
  it('a series mode overrides the chart mode', () => {
    expect(toAxisSeries([{ values: [1], mode: 'bar' }, { values: [1], mode: 'nope' }], 'line', undefined).series.map((s) => s.mode)).toEqual(['bar', 'line']);
  });
  it('gives bars half a spacing each side and a floor at the baseline', () => {
    const { series } = toAxisSeries([{ values: [10, 20, 30], x: [1000, 2000, 3000], mode: 'bar' }], 'line', undefined);
    const d = barDomains(series, undefined, 0)!;
    expect(d.domain).toEqual([500, 3500]);
    expect(d.yDomain[0]).toBe(0);
    expect(barDomains(series, [5, 50], 0)!.yDomain).toEqual([5, 50]);
    expect(barDomains(series, [null, 50], 0)!.yDomain).toEqual([0, 50]);
  });
  it('keeps a line chart on its data-driven domains', () => {
    const { series } = toAxisSeries([{ values: [1, 2] }], 'line', undefined);
    expect(barDomains(series, undefined, 0)).toBeUndefined();
  });
  it('lets a negative value pull the bar floor below the baseline', () => {
    const { series } = toAxisSeries([{ values: [-5, 5], mode: 'bar' }], 'line', undefined);
    expect(barDomains(series, undefined, 0)!.yDomain[0]).toBe(-5);
  });
  it('reads a nullable range, ticks, thresholds and bands', () => {
    expect(nullableRange([0, null])).toEqual([0, null]);
    expect(nullableRange([NaN, 'x'])).toEqual([null, null]);
    expect(nullableRange([1])).toBeUndefined();
    expect(chartTicks(1)).toBe(2);
    expect(chartTicks(99)).toBe(12);
    expect(chartTicks(5.9)).toBe(5);
    expect(chartTicks('5')).toBeUndefined();
    const th = chartThresholds([{ value: 80, tone: 'warn' }, { value: 'x' }, null, ...Array.from({ length: 30 }, () => ({ value: 1 }))]);
    expect(th[0].color).toContain('--warn');
    expect(chartThresholds(Array.from({ length: 30 }, () => ({ value: 1 })))).toHaveLength(MAX_CHART_THRESHOLDS);
    const bd = chartBands([{ from: 9, to: 3 }, { from: 'a', to: 1 }, ...Array.from({ length: 40 }, () => ({ from: 0, to: 1 }))]);
    expect(bd[0]).toMatchObject({ startT: 3, endT: 9 });
    expect(chartBands(Array.from({ length: 40 }, () => ({ from: 0, to: 1 })))).toHaveLength(MAX_CHART_BANDS);
    expect(bd.length).toBeLessThanOrEqual(MAX_CHART_BANDS);
  });
  it('orders an epoch pair and caps a silhouette', () => {
    expect(epochPair([5, 1])).toEqual([1, 5]);
    expect(epochPair([1, NaN])).toBeUndefined();
    expect(epochPair([1])).toBeUndefined();
    expect(silhouettePoints(Array.from({ length: 999 }, (_, i) => ({ t: i, v: i })))).toHaveLength(MAX_SILHOUETTE);
    expect(silhouettePoints([{ t: 1, v: 'x' }, null])).toEqual([]);
  });
});

describe('calendar days', () => {
  it('round-trips a local day and rejects dates that do not exist', () => {
    const ms = parseIsoDay('2026-02-14')!;
    expect(toIsoDay(ms)).toBe('2026-02-14');
    expect(new Date(ms).getHours()).toBe(0);
    expect(parseIsoDay('2026-02-30')).toBeUndefined();
    expect(parseIsoDay('2026-13-01')).toBeUndefined();
    expect(parseIsoDay('2026-2-1')).toBeUndefined();
    expect(parseIsoDay('2026-02-14T00:00')).toBeUndefined();
    expect(parseIsoDay(20260214)).toBeUndefined();
    expect(parseIsoDay(parseIsoDay)).toBeUndefined();
  });
  it('accepts a leap day only in a leap year', () => {
    expect(parseIsoDay('2028-02-29')).toBeDefined();
    expect(parseIsoDay('2027-02-29')).toBeUndefined();
  });
  it('reads a month object (1 to 12) and reports one back', () => {
    const ms = monthStartOf({ year: 2026, month: 12 })!;
    expect(new Date(ms).getMonth()).toBe(11);
    expect(new Date(ms).getDate()).toBe(1);
    expect(monthOf(ms)).toEqual({ year: 2026, month: 12 });
    expect(monthStartOf({ year: 2026, month: 0 })).toBeUndefined();
    expect(monthStartOf({ year: 2026, month: 13 })).toBeUndefined();
    expect(monthStartOf({ year: 2026.5, month: 1 })).toBeUndefined();
    expect(monthStartOf({ year: 99999, month: 1 })).toBeUndefined();
    expect(monthStartOf(null)).toBeUndefined();
    expect(monthStartOf('2026-01')).toBeUndefined();
  });
});

describe('prompt charset', () => {
  it('names the rule a value breaks and lets an empty value pass', () => {
    expect(promptCharsetError('123', 'digits')).toBeUndefined();
    expect(promptCharsetError('12a', 'digits')).toBe('sdk.prompt.digitsOnly');
    expect(promptCharsetError('a-b_9', 'identifier')).toBeUndefined();
    expect(promptCharsetError('a b', 'identifier')).toBe('sdk.prompt.identifierOnly');
    expect(promptCharsetError('<x>', 'identifier')).toBe('sdk.prompt.identifierOnly');
    expect(promptCharsetError('anything !', 'any')).toBeUndefined();
    expect(promptCharsetError('anything', '^(a+)+$')).toBeUndefined();
    expect(promptCharsetError('', 'digits')).toBeUndefined();
  });
  it('rejects a digit line break trick', () => {
    expect(promptCharsetError('1\n', 'digits')).toBe('sdk.prompt.digitsOnly');
  });
});

describe('motion tokens', () => {
  it('maps speed tokens and falls back', () => {
    expect(glideMs('fast')).toBe(GLIDE_MS.fast);
    expect(glideMs('slow')).toBe(GLIDE_MS.slow);
    expect(glideMs('warp')).toBeUndefined();
    expect(glideMs(undefined)).toBeUndefined();
    expect(animateMs('slow')).toBe(ANIMATE_MS.slow);
    expect(animateMs('warp')).toBe(ANIMATE_MS.normal);
    expect(animateMs(undefined)).toBe(ANIMATE_MS.normal);
  });
});
