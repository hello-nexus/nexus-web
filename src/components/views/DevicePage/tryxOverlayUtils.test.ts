// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { resolveHour12, type DateFormat } from '../../../lib/units';
import type { HardwareSensor } from '../../../hooks/useSensors';
import { SENSOR_CATEGORIES } from '../../../panel/widgets/monitoring/sensorCategories';
import {
  applyDockedOverlayLayout,
  clampUnit,
  dockedOverlayItemPosition,
  formatTryxClockPreview,
  formatTryxStorageFreePercent,
  isTryxOverlayAlign,
  isTryxSensorGroup,
  scalePanelMetric,
  tryxClockSensors,
  tryxFontCssStyle,
  tryxOverlayJustifyStyle,
  formatTryxSensorValue,
  tryxOverlayPreviewValue,
  tryxSensorOptionsForGroup,
  tryxSensorPlaceholder,
  tryxStorageFreePercent,
  TRYX_FONTS,
  TRYX_FONT_LABEL_KEYS,
  TRYX_LABEL_FONT_PANEL_PX,
  TRYX_LABEL_OFFSET_PANEL_PX,
  TRYX_OVERLAY_ALIGNS,
  TRYX_SENSOR_GROUPS,
  TRYX_SENSOR_GROUP_DISPLAY_ORDER,
  TRYX_STORAGE_CAPACITY_BYTES,
  TRYX_VALUE_FONT_PANEL_PX,
  type TryxSensorsByGroup,
} from './tryxOverlayUtils';

describe('clampUnit', () => {
  it('clamps to 0..1', () => {
    expect(clampUnit(-0.5)).toBe(0);
    expect(clampUnit(1.5)).toBe(1);
    expect(clampUnit(0.42)).toBe(0.42);
  });
});

describe('TRYX_FONTS / TRYX_FONT_LABEL_KEYS', () => {
  it('has exactly the 9 documented font options, each with a label key', () => {
    expect(TRYX_FONTS).toEqual([
      'roboto-regular', 'roboto-thin', 'roboto-light', 'roboto-medium',
      'roboto-bold', 'roboto-black', 'roboto-italic', 'roboto-condensed', 'monospace',
    ]);
    for (const font of TRYX_FONTS) {
      expect(TRYX_FONT_LABEL_KEYS[font]).toMatch(/^devices\.tryx\.font/);
    }
  });
});

describe('tryxFontCssStyle', () => {
  it('maps weight keywords to their numeric CSS weight', () => {
    expect(tryxFontCssStyle('roboto-thin').fontWeight).toBe(100);
    expect(tryxFontCssStyle('roboto-light').fontWeight).toBe(300);
    expect(tryxFontCssStyle('roboto-regular').fontWeight).toBe(400);
    expect(tryxFontCssStyle('roboto-medium').fontWeight).toBe(500);
    expect(tryxFontCssStyle('roboto-bold').fontWeight).toBe(700);
    expect(tryxFontCssStyle('roboto-black').fontWeight).toBe(900);
  });

  it('sets italic style only for roboto-italic', () => {
    expect(tryxFontCssStyle('roboto-italic').fontStyle).toBe('italic');
    expect(tryxFontCssStyle('roboto-regular').fontStyle).toBeUndefined();
  });

  it('uses the monospace font family only for monospace', () => {
    expect(tryxFontCssStyle('monospace').fontFamily).toBe('var(--font-mono)');
    expect(tryxFontCssStyle('roboto-regular').fontFamily).toBe('var(--font-sans)');
  });

  it('falls back to the regular style for an unknown font value', () => {
    expect(tryxFontCssStyle('not-a-font')).toEqual(tryxFontCssStyle('roboto-regular'));
  });
});

describe('scalePanelMetric', () => {
  it('scales the panel constant by size percent and preview height', () => {
    // At 100% size, a 1080px-tall preview reproduces the panel px 1:1.
    expect(scalePanelMetric(TRYX_VALUE_FONT_PANEL_PX, 100, 1080)).toBeCloseTo(130);
    expect(scalePanelMetric(TRYX_LABEL_FONT_PANEL_PX, 100, 1080)).toBeCloseTo(52);
    expect(scalePanelMetric(TRYX_LABEL_OFFSET_PANEL_PX, 100, 1080)).toBeCloseTo(150);
  });

  it('scales linearly with the size percent', () => {
    expect(scalePanelMetric(130, 50, 1080)).toBeCloseTo(65);
    expect(scalePanelMetric(130, 150, 1080)).toBeCloseTo(195);
  });

  it('scales linearly with a smaller preview height', () => {
    expect(scalePanelMetric(130, 100, 540)).toBeCloseTo(65);
  });
});

describe('isTryxOverlayAlign', () => {
  it('accepts exactly left/center/right', () => {
    expect(TRYX_OVERLAY_ALIGNS).toEqual(['left', 'center', 'right']);
    for (const align of TRYX_OVERLAY_ALIGNS) expect(isTryxOverlayAlign(align)).toBe(true);
  });

  it('rejects anything else', () => {
    expect(isTryxOverlayAlign('middle')).toBe(false);
    expect(isTryxOverlayAlign(undefined)).toBe(false);
    expect(isTryxOverlayAlign(1)).toBe(false);
  });
});

describe('tryxOverlayJustifyStyle', () => {
  it('left has no transform and left text-align', () => {
    expect(tryxOverlayJustifyStyle('left')).toEqual({ textAlign: 'left' });
  });

  it('center shifts left 50% and centers the text', () => {
    expect(tryxOverlayJustifyStyle('center')).toEqual({ textAlign: 'center', transform: 'translateX(-50%)' });
  });

  it('right shifts left 100% and right-aligns the text', () => {
    expect(tryxOverlayJustifyStyle('right')).toEqual({ textAlign: 'right', transform: 'translateX(-100%)' });
  });
});

describe('dockedOverlayItemPosition', () => {
  it('anchors x per alignment', () => {
    expect(dockedOverlayItemPosition('left', 0, 1).x).toBeCloseTo(0.04);
    expect(dockedOverlayItemPosition('center', 0, 1).x).toBeCloseTo(0.5);
    expect(dockedOverlayItemPosition('right', 0, 1).x).toBeCloseTo(0.96);
  });

  it('centers the stack vertically by enabled count, 0.24 apart', () => {
    // One stat sits near the vertical center; four fill the panel evenly.
    expect(dockedOverlayItemPosition('left', 0, 1).y).toBeCloseTo(0.38);
    expect(dockedOverlayItemPosition('left', 0, 4).y).toBeCloseTo(0.02);
    expect(dockedOverlayItemPosition('left', 1, 4).y).toBeCloseTo(0.26);
    expect(dockedOverlayItemPosition('left', 2, 4).y).toBeCloseTo(0.50);
    expect(dockedOverlayItemPosition('right', 3, 4).y).toBeCloseTo(0.74);
  });
});

describe('applyDockedOverlayLayout', () => {
  it('recomputes positions only for enabled items, in slot order, centered', () => {
    const items = [
      { enabled: true, x: 0.11, y: 0.22 },
      { enabled: false, x: 0.33, y: 0.44 },
      { enabled: true, x: 0.55, y: 0.66 },
    ];
    const next = applyDockedOverlayLayout(items, 'left');
    // Two enabled stats: the stack (2 * 0.24) is centered on 0.5, so it starts at 0.30.
    expect(next[0].enabled).toBe(true);
    expect(next[0].x).toBeCloseTo(0.04);
    expect(next[0].y).toBeCloseTo(0.26);
    // Disabled item is left untouched.
    expect(next[1]).toEqual({ enabled: false, x: 0.33, y: 0.44 });
    // Second ENABLED item gets enabled-index 1, one step down.
    expect(next[2].enabled).toBe(true);
    expect(next[2].x).toBeCloseTo(0.04);
    expect(next[2].y).toBeCloseTo(0.50);
  });

  it('centers a single docked stat vertically and re-anchors x by align', () => {
    const items = [{ enabled: true, x: 0.04, y: 0.10 }];
    expect(applyDockedOverlayLayout(items, 'right')[0]).toEqual({ enabled: true, x: 0.96, y: 0.38 });
  });
});

describe('isTryxSensorGroup', () => {
  it('accepts the 8 monitoring groups in SENSOR_CATEGORIES order, plus the clock pseudo-device', () => {
    expect(TRYX_SENSOR_GROUPS.slice(0, SENSOR_CATEGORIES.length)).toEqual(SENSOR_CATEGORIES);
    expect(TRYX_SENSOR_GROUPS).toEqual(['quick', 'cpu', 'gpu', 'memory', 'motherboard', 'storage', 'network', 'fps', 'clock']);
    for (const group of TRYX_SENSOR_GROUPS) expect(isTryxSensorGroup(group)).toBe(true);
  });

  it('rejects an unrelated string', () => {
    expect(isTryxSensorGroup('fan')).toBe(false);
    expect(isTryxSensorGroup(undefined)).toBe(false);
  });
});

function sensor(partial: Partial<HardwareSensor> & { id: string; name: string; type: string }): HardwareSensor {
  return { value: 0, units: '', formatted: '', parent: { id: '', name: '' }, ...partial };
}

describe('tryxSensorOptionsForGroup', () => {
  it('shows a translated sensor type in the option label and keeps the raw type', () => {
    const sensorsByGroup: TryxSensorsByGroup = {
      quick: [], cpu: [sensor({ id: 'cpu-temp', name: 'CPU Package', type: 'Temperature' })], gpu: [], memory: [], motherboard: [], storage: [], network: [], fps: [], clock: [],
    };
    const [option] = tryxSensorOptionsForGroup('cpu', sensorsByGroup, key => `<${key}>`);
    expect(option.optionLabel).toBe('Package (<monitoring.sensorType.temperature>)');
    expect(option.type).toBe('Temperature');
  });

  it('strips the device-name prefix and appends the sensor type', () => {
    const sensorsByGroup: TryxSensorsByGroup = {
      quick: [],
      cpu: [sensor({ id: 'cpu-temp', name: 'CPU Package', type: 'Temperature' })],
      gpu: [],
      memory: [],
      motherboard: [],
      storage: [],
      network: [],
      fps: [],
      clock: [],
    };
    const options = tryxSensorOptionsForGroup('cpu', sensorsByGroup);
    expect(options).toEqual([
      { value: 'cpu-temp', bareLabel: 'Package', prefixedLabel: 'CPU Package', type: 'Temperature', optionLabel: 'Package (Temperature)' },
    ]);
  });

  it('does not strip a prefix for the motherboard group', () => {
    const sensorsByGroup: TryxSensorsByGroup = {
      quick: [], cpu: [], gpu: [], memory: [], storage: [], network: [], fps: [],
      motherboard: [sensor({ id: 'fan-1', name: 'Fan 1', type: 'Fan' })],
    };
    const options = tryxSensorOptionsForGroup('motherboard', sensorsByGroup);
    expect(options).toEqual([
      { value: 'fan-1', bareLabel: 'Fan 1', prefixedLabel: 'Fan 1', type: 'Fan', optionLabel: 'Fan 1 (Fan)' },
    ]);
  });

  it('does not strip a prefix for the fps group', () => {
    const sensorsByGroup: TryxSensorsByGroup = {
      quick: [], cpu: [], gpu: [], memory: [], motherboard: [], storage: [], network: [],
      fps: [sensor({ id: 'fps/current', name: 'FPS', type: 'Framerate' })],
      clock: [],
    };
    const options = tryxSensorOptionsForGroup('fps', sensorsByGroup);
    expect(options).toEqual([
      { value: 'fps/current', bareLabel: 'FPS', prefixedLabel: 'FPS', type: 'Framerate', optionLabel: 'FPS (Framerate)' },
    ]);
  });

  it('does not strip a prefix and drops the type suffix for the quick group', () => {
    const sensorsByGroup: TryxSensorsByGroup = {
      quick: [sensor({ id: 'summary/cpu-temp', name: 'CPU Temperature', type: 'Temperature' })],
      cpu: [], gpu: [], memory: [], motherboard: [], storage: [], network: [], fps: [],
    };
    const options = tryxSensorOptionsForGroup('quick', sensorsByGroup);
    expect(options).toEqual([
      { value: 'summary/cpu-temp', bareLabel: 'CPU Temperature', prefixedLabel: 'CPU Temperature', type: 'Temperature', optionLabel: 'CPU Temperature' },
    ]);
  });

  it('dedupes sensors sharing an id and skips ids missing entirely', () => {
    const sensorsByGroup: TryxSensorsByGroup = {
      quick: [],
      cpu: [
        sensor({ id: 'x', name: 'CPU Total', type: 'Load' }),
        sensor({ id: 'x', name: 'CPU Total dup', type: 'Load' }),
        sensor({ id: '', name: 'No id', type: 'Load' }),
      ],
      gpu: [], memory: [], motherboard: [], storage: [], network: [], fps: [],
    };
    expect(tryxSensorOptionsForGroup('cpu', sensorsByGroup)).toHaveLength(1);
  });
});

describe('tryxSensorPlaceholder', () => {
  it('returns a representative placeholder per sensor type', () => {
    expect(tryxSensorPlaceholder('Temperature')).toBe('45°C');
    expect(tryxSensorPlaceholder('Load')).toBe('34%');
    expect(tryxSensorPlaceholder('Voltage')).toBe('1.25V');
    expect(tryxSensorPlaceholder('Framerate')).toBe('60fps');
    expect(tryxSensorPlaceholder('FrameTime')).toBe('16.7ms');
  });

  it('falls back to a dash for an unrecognized type', () => {
    expect(tryxSensorPlaceholder('Unknown')).toBe('--');
  });
});

describe('formatTryxSensorValue', () => {
  it('uses the shared decimals rule by default (one decimal for temp/load/power/frequency)', () => {
    expect(formatTryxSensorValue('Temperature', 52.44)).toBe('52.4°C');
    expect(formatTryxSensorValue('Load', 33.65)).toBe('33.6%');
    expect(formatTryxSensorValue('Frequency', 5999.55)).toBe('5999.6MHz');
    expect(formatTryxSensorValue('Power', 64.7)).toBe('64.7W');
    expect(formatTryxSensorValue('Flow', 120.46)).toBe('120.5L/h');
    expect(formatTryxSensorValue('Noise', 31.25)).toBe('31.3dBA');
  });

  it('keeps whole numbers for clock, fan and fps', () => {
    expect(formatTryxSensorValue('Clock', 4699.8)).toBe('4700MHz');
    expect(formatTryxSensorValue('SmallData', 511.6)).toBe('512MB');
    expect(formatTryxSensorValue('Fan', 1199.4)).toBe('1199RPM');
    expect(formatTryxSensorValue('Framerate', 59.6)).toBe('60fps');
  });

  it('rounds temp/load/power/frequency to whole numbers when the setting is on', () => {
    expect(formatTryxSensorValue('Temperature', 52.5, true)).toBe('53°C');
    expect(formatTryxSensorValue('Load', 33.6, true)).toBe('34%');
    expect(formatTryxSensorValue('Power', 64.7, true)).toBe('65W');
    expect(formatTryxSensorValue('Frequency', 5999.5, true)).toBe('6000MHz');
  });

  it('keeps fixed precision for voltage, current, frame time and data', () => {
    expect(formatTryxSensorValue('Voltage', 1.2345, true)).toBe('1.234V');
    expect(formatTryxSensorValue('Voltage', 0.85)).toBe('0.850V');
    expect(formatTryxSensorValue('Current', 1.5)).toBe('1.500A');
    expect(formatTryxSensorValue('FrameTime', 16.66, true)).toBe('16.7ms');
    expect(formatTryxSensorValue('Data', 12.94)).toBe('12.9GB');
  });

  it('scales throughput bytes/sec to a readable unit (matches the service)', () => {
    expect(formatTryxSensorValue('Throughput', 12_000_000)).toBe('11.4MB/s');
    expect(formatTryxSensorValue('Throughput', 50_000)).toBe('48.8KB/s');
    expect(formatTryxSensorValue('Throughput', 512)).toBe('512B/s');
  });
});

describe('tryxStorageFreePercent / formatTryxStorageFreePercent', () => {
  it('computes remaining percent against the fixed 2 GiB capacity', () => {
    expect(tryxStorageFreePercent(50305560)).toBeCloseTo(97.657, 3);
    expect(formatTryxStorageFreePercent(50305560, 'dot')).toBe('97.7%');
  });

  it('reports 100% free at zero bytes used', () => {
    expect(tryxStorageFreePercent(0)).toBe(100);
    expect(formatTryxStorageFreePercent(0, 'dot')).toBe('100.0%');
  });

  it('reports 0% free once used bytes reach capacity', () => {
    expect(tryxStorageFreePercent(TRYX_STORAGE_CAPACITY_BYTES)).toBe(0);
    expect(formatTryxStorageFreePercent(TRYX_STORAGE_CAPACITY_BYTES, 'dot')).toBe('0.0%');
  });

  it('clamps to 0 rather than going negative when used exceeds capacity', () => {
    expect(tryxStorageFreePercent(TRYX_STORAGE_CAPACITY_BYTES * 2)).toBe(0);
  });
});

describe('tryxOverlayPreviewValue', () => {
  const sensorsByGroup: TryxSensorsByGroup = {
    quick: [],
    cpu: [sensor({ id: 'cpu-temp', name: 'CPU Package', type: 'Temperature', value: 52.4, formatted: '52.4 °C' })],
    gpu: [], memory: [], motherboard: [], storage: [], network: [],
    fps: [sensor({ id: 'fps/current', name: 'FPS', type: 'Framerate', value: 59.6, formatted: '60' })],
    clock: [],
  };

  it('formats the live value with the panel firmware rounding, not the monitoring string', () => {
    expect(tryxOverlayPreviewValue('cpu', 'cpu-temp', 'Temperature', sensorsByGroup)).toBe('52.4°C');
    expect(tryxOverlayPreviewValue('cpu', 'cpu-temp', 'Temperature', sensorsByGroup, true)).toBe('52°C');
  });

  it('falls back to a type-appropriate placeholder when the sensor is not live', () => {
    expect(tryxOverlayPreviewValue('cpu', 'missing-id', 'Load', sensorsByGroup)).toBe('34%');
  });

  it('formats a live fps sensor with the panel firmware rounding', () => {
    expect(tryxOverlayPreviewValue('fps', 'fps/current', 'Framerate', sensorsByGroup)).toBe('60fps');
  });

  it('falls back to the fps placeholder when the sensor is not live', () => {
    expect(tryxOverlayPreviewValue('fps', 'missing-id', 'FrameTime', sensorsByGroup)).toBe('16.7ms');
  });

  it('shows the service word of a charging peripheral level, as the panel does', () => {
    const withBattery: TryxSensorsByGroup = {
      ...sensorsByGroup,
      quick: [sensor({ id: 'battery/peripheral/k/level', name: 'Charge Level', type: 'Level', value: 1, formatted: 'Charging', charging: true })],
    };
    expect(tryxOverlayPreviewValue('quick', 'battery/peripheral/k/level', 'Level', withBattery)).toBe('Charging');
    const exact: TryxSensorsByGroup = { ...sensorsByGroup, quick: [sensor({ id: 'battery/peripheral/k/level', name: 'Charge Level', type: 'Level', value: 61.5, formatted: '62%' })] };
    expect(tryxOverlayPreviewValue('quick', 'battery/peripheral/k/level', 'Level', exact)).toBe('62%');
  });
});

describe('clock pseudo-device', () => {
  const at = (h: number, m: number) => new Date(2026, 10, 14, h, m, 0);
  const sensorsByGroup: TryxSensorsByGroup = {
    quick: [], cpu: [], gpu: [], memory: [], motherboard: [], storage: [], network: [], fps: [],
    clock: tryxClockSensors(id => ({ time: 'Time', date: 'Date', datetime: 'Date & Time' })[id]),
  };
  const ctx = (now: Date, timeFormat: 'system' | '12h' | '24h' = '24h', dateFormat: DateFormat = 'system') => ({ now, timeFormat, dateFormat });

  it('offers time, date, then date and time by translated name but sends an empty label', () => {
    expect(tryxSensorOptionsForGroup('clock', sensorsByGroup)).toEqual([
      { value: 'time', optionLabel: 'Time', bareLabel: 'Time', prefixedLabel: '', type: 'Text' },
      { value: 'date', optionLabel: 'Date', bareLabel: 'Date', prefixedLabel: '', type: 'Text' },
      { value: 'datetime', optionLabel: 'Date & Time', bareLabel: 'Date & Time', prefixedLabel: '', type: 'Text' },
    ]);
  });

  it('lists the clock group first in the display order, then the shared categories', () => {
    expect(TRYX_SENSOR_GROUP_DISPLAY_ORDER).toEqual(['clock', ...SENSOR_CATEGORIES]);
  });

  it('renders 24h as HH:mm, zero-padding a single-digit hour', () => {
    expect(formatTryxClockPreview('time', ctx(at(9, 5)))).toBe('09:05');
    expect(formatTryxClockPreview('time', ctx(at(15, 7), '24h'))).toBe('15:07');
  });

  it('renders 12h as h:mm with English AM/PM, including midnight and noon', () => {
    expect(formatTryxClockPreview('time', ctx(at(9, 5), '12h'))).toBe('9:05 AM');
    expect(formatTryxClockPreview('time', ctx(at(15, 5), '12h'))).toBe('3:05 PM');
    expect(formatTryxClockPreview('time', ctx(at(0, 30), '12h'))).toBe('12:30 AM');
    expect(formatTryxClockPreview('time', ctx(at(12, 0), '12h'))).toBe('12:00 PM');
  });

  it('maps a system date to "ddd, mmm d" and keeps English names whatever the app language', () => {
    expect(formatTryxClockPreview('date', ctx(at(9, 5)))).toBe('Sat, Nov 14');
    // The preview takes no locale, so a non-English app language cannot leak in.
    expect(formatTryxClockPreview('date', ctx(at(9, 5), '24h', 'dd.mm.yyyy'))).toBe('14.11.2026');
    expect(formatTryxClockPreview('date', ctx(at(9, 5), '24h', 'ddd d mmm'))).toBe('Sat 14 Nov');
  });

  it('renders datetime as date, two spaces, then time with each part following its own rules', () => {
    expect(formatTryxClockPreview('datetime', ctx(at(9, 5)))).toBe('Sat, Nov 14  09:05');
    expect(formatTryxClockPreview('datetime', ctx(at(15, 5), '12h', 'dd.mm.yyyy'))).toBe('14.11.2026  3:05 PM');
  });

  it('renders a system time format per the service hour cycle, in the service text shape', () => {
    expect(formatTryxClockPreview('time', { ...ctx(at(15, 7), 'system'), systemClock12h: true })).toBe('3:07 PM');
    expect(formatTryxClockPreview('time', { ...ctx(at(15, 7), 'system'), systemClock12h: false })).toBe('15:07');
  });

  it('falls back to the browser hour cycle for a system format when the service omits it', () => {
    const expected = resolveHour12('system') ? '3:07 PM' : '15:07';
    expect(formatTryxClockPreview('time', ctx(at(15, 7), 'system'))).toBe(expected);
  });

  it('ignores the service hour cycle for an explicit 12h or 24h format', () => {
    expect(formatTryxClockPreview('time', { ...ctx(at(15, 7), '24h'), systemClock12h: true })).toBe('15:07');
    expect(formatTryxClockPreview('time', { ...ctx(at(15, 7), '12h'), systemClock12h: false })).toBe('3:07 PM');
  });

  it('routes the clock device through tryxOverlayPreviewValue', () => {
    expect(tryxOverlayPreviewValue('clock', 'time', 'Text', sensorsByGroup, false, ctx(at(9, 5)))).toBe('09:05');
    expect(tryxOverlayPreviewValue('clock', 'time', 'Text', sensorsByGroup)).toBe('--');
  });
});
