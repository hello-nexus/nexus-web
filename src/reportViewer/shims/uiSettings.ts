import type { DateFormat, NumberFormat, TempUnit, TimeFormat } from '../../lib/units';

// Stands in for hooks/useUiSettings inside the report viewer bundle: the shared chart reads the unit
// preferences the report was exported with instead of the app's settings provider.

interface UnitPrefs {
  monitoringTempUnit: TempUnit;
  timeFormat: TimeFormat;
  numberFormat: NumberFormat;
  monitoringWholeNumbers: boolean;
  dateFormat: DateFormat;
}

let prefs: UnitPrefs = {
  monitoringTempUnit: 'c',
  timeFormat: 'system',
  numberFormat: 'system',
  monitoringWholeNumbers: false,
  dateFormat: 'system',
};

export function setViewerUnitPrefs(next: { tempUnit: TempUnit; timeFormat: TimeFormat; numberFormat: NumberFormat; dateFormat: DateFormat }): void {
  prefs = { ...prefs, monitoringTempUnit: next.tempUnit, timeFormat: next.timeFormat, numberFormat: next.numberFormat, dateFormat: next.dateFormat };
}

export function useUnitPrefs(): UnitPrefs {
  return prefs;
}
