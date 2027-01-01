import { useCallback, useMemo } from 'react';
import { Select } from '../../../../components/common/Select/Select';
import { useSensors } from '../../../../hooks/useSensors';
import { EMPTY_SENSOR_EXTRAS, useSensorExtras } from '../../../../hooks/useSensorExtras';
import { useTranslation } from '../../../../lib/i18n';
import { DECK_MONITORING_CATEGORIES, resolveMonitoringSensor } from '../../deck/deckMonitoring';
import type { DeckMonitoringCategory } from '../../deck/types';
import { buildNicNetworkSensors } from '../networkSensors';
import { isExtrasBackedDevice } from '../perfSlots';
import { currentFanProbeName, fanProbeAlias } from '../sensorCategories';
import { CATEGORY_LABEL_KEYS, selectedSensorValue, sensorsForDevice, visibleDeviceKeys, type SensorOption } from '../sensorPicker';
import type { HardwareSensor } from '../../../../hooks/useSensors';
import styles from './SensorPicker.module.scss';

const AUTOMATIC_VALUE = '__automatic__';
// The warning row that stands for a saved sensor the list no longer has.
const MISSING_VALUE = '__missing__';

/** A caller's own option list in place of the live monitoring sensors: its categories (DeviceKey values, shown with the monitoring labels) and each one's options. */
export interface SensorPickerSource {
  categories: readonly string[];
  optionsFor: (category: string) => SensorOption[];
}

export interface SensorSelection {
  category: string;
  sensor: string;
}

/** Live sensor state and a resolver for a stored (category, sensor id) pair. */
export function useSensorLookup() {
  const sensors = useSensors(true);
  const extras = useSensorExtras(true);
  const networkSensors = useMemo(() => buildNicNetworkSensors(extras.nics), [extras.nics]);
  const resolve = useCallback(
    (category: string, sensor: string): HardwareSensor | undefined =>
      resolveMonitoringSensor(sensors, category as DeckMonitoringCategory, sensor, [], networkSensors, extras),
    [sensors, networkSensors, extras],
  );
  return { sensors, extras, networkSensors, resolve };
}

/**
 * The category + sensor Select pair of the monitoring pickers. A stored sensor
 * that this PC does not list shows the placeholder rather than another sensor,
 * and a category change picks that category's first sensor. `onChange` also
 * receives the resolved sensor (undefined while it has no reading) so a caller
 * can derive a default range.
 */
export function SensorPicker({ lookup, source, category, sensor, onChange, disabled, className, categories, sensorTypes, automatic, isUnavailable, unavailableSuffix, placeholder }: {
  /** The caller's own useSensorLookup, so a row subscribes to the sensors once; omitted when `source` supplies the options. */
  lookup?: ReturnType<typeof useSensorLookup>;
  /** Replaces the live monitoring sensors; `onChange` then receives no resolved sensor. */
  source?: SensorPickerSource;
  category: string;
  sensor: string;
  onChange: (selection: SensorSelection, resolved: HardwareSensor | undefined) => void;
  disabled?: boolean;
  className?: string;
  /** Restricts the offered categories. */
  categories?: readonly string[];
  /** Restricts the offered sensors to these sensor types. */
  sensorTypes?: readonly string[];
  /** Adds a leading option that stands for the caller's own automatic choice; `active` shows it selected. */
  automatic?: { label: string; active: boolean; onSelect: () => void };
  /** Marks a sensor the caller cannot accept (e.g. one already tracked elsewhere): it is listed disabled with `unavailableSuffix`, never auto-picked, and a device whose sensors are all unavailable is disabled too. The caller keeps its own current sensor available. */
  isUnavailable?: (category: string, option: SensorOption) => boolean;
  unavailableSuffix?: string;
  /** Text for the sensor Select while no sensor is chosen yet, instead of the "unavailable" wording; for a picker that starts empty. */
  placeholder?: string;
}) {
  const { t } = useTranslation();
  const sensors = lookup?.sensors;
  const extras = lookup?.extras ?? EMPTY_SENSOR_EXTRAS;
  const networkSensors = lookup?.networkSensors ?? [];
  const resolve = (c: string, id: string) => lookup?.resolve(c, id);
  // A fan probe saved under Cooler before it had its own category reads, and shows, as a fan sensor.
  const device = (source ? category : fanProbeAlias(category as DeckMonitoringCategory, sensor, extras)) as DeckMonitoringCategory;
  const savedKey = device === category ? sensor : currentFanProbeName(sensor);
  // FPS has no reading the lighting service can resolve, so it is not offered.
  const optionsFor = (d: DeckMonitoringCategory) => {
    const all = source ? source.optionsFor(d) : sensors ? sensorsForDevice(sensors, networkSensors, extras, d) : [];
    return sensorTypes ? all.filter(o => o.type !== undefined && sensorTypes.includes(o.type)) : all;
  };
  const allUnavailable = (d: string) => {
    const options = optionsFor(d as DeckMonitoringCategory);
    return !!isUnavailable && options.length > 0 && options.every(o => isUnavailable(d, o));
  };
  const categoryKeys = source ? (source.categories.includes(device) ? source.categories : [device, ...source.categories])
    : sensors ? visibleDeviceKeys(DECK_MONITORING_CATEGORIES, device, sensors, networkSensors, extras) : [];
  const categoryOptions = categoryKeys
    .filter(c => c !== 'fps' && c in CATEGORY_LABEL_KEYS && (!categories || c === device || categories.includes(c)))
    .map(c => ({ value: c, label: t(CATEGORY_LABEL_KEYS[c as keyof typeof CATEGORY_LABEL_KEYS]), disabled: c !== device && allUnavailable(c) }));
  const marked = (d: string, options: SensorOption[]): SensorOption[] => isUnavailable
    ? options.map(o => isUnavailable(d, o) ? { ...o, disabled: true, label: unavailableSuffix ? `${o.label} (${unavailableSuffix})` : o.label } : o)
    : options;
  const shown = marked(device, optionsFor(device));
  const sensorOptions: SensorOption[] = automatic ? [{ value: AUTOMATIC_VALUE, label: automatic.label }, ...shown] : shown;
  const listed = sensorOptions.some(o => o.value === savedKey || o.sensorName === savedKey);
  const sensorValue = automatic?.active ? AUTOMATIC_VALUE : listed ? selectedSensorValue(sensorOptions, savedKey) : '';
  // "Missing" needs loaded data (the extras frame, or the caller's source): before it a saved sensor is just not listed yet.
  const sensorMissing = !!sensor && !listed && (source ? source.categories.length > 0 : isExtrasBackedDevice(device) && extras !== EMPTY_SENSOR_EXTRAS);
  // The automatic choice does not read the saved sensor, so a stale one is not shown while it is active.
  const showMissing = sensorMissing && !automatic?.active;
  const selectOptions = showMissing
    ? [{ value: MISSING_VALUE, label: t('monitoring.sensorMissing'), warning: true }, ...sensorOptions]
    : sensorOptions;

  const pickCategory = (next: string) => {
    const options = optionsFor(next as DeckMonitoringCategory).filter(o => !isUnavailable?.(next, o));
    if (options.length === 0) return;
    const first = selectedSensorValue(options, '');
    onChange({ category: next, sensor: first }, resolve(next, first));
  };

  return (
    <div className={`${styles.row} ${className ?? ''}`}>
      <Select
        className={styles.category}
        value={device}
        options={categoryOptions}
        onChange={pickCategory}
        disabled={disabled}
        ariaLabel={t('monitoring.settings.device')}
      />
      <Select
        className={styles.sensor}
        value={showMissing ? MISSING_VALUE : sensorValue}
        options={selectOptions}
        placeholder={placeholder ?? t('lighting.sensor.unavailable')}
        onChange={next => {
          if (next === MISSING_VALUE) return;
          if (automatic && next === AUTOMATIC_VALUE) {
            automatic.onSelect();
            return;
          }
          onChange({ category, sensor: next }, resolve(category, next));
        }}
        disabled={disabled}
        ariaLabel={t('monitoring.settings.sensor')}
      />
    </div>
  );
}
