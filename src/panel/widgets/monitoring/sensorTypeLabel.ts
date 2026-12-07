// The sensor type the service reports ("Level", "Temperature") is an English
// identifier that filters and rules match on. It is translated only where it is
// shown, as the "(type)" suffix of a picker option.

const TYPE_KEYS: Readonly<Record<string, string>> = {
  Clock: 'monitoring.sensorType.clock',
  Conductivity: 'monitoring.sensorType.conductivity',
  Control: 'monitoring.sensorType.control',
  Current: 'monitoring.sensorType.current',
  Data: 'monitoring.sensorType.data',
  Energy: 'monitoring.sensorType.energy',
  Factor: 'monitoring.sensorType.factor',
  Fan: 'monitoring.sensorType.fan',
  Flow: 'monitoring.sensorType.flow',
  Frequency: 'monitoring.sensorType.frequency',
  Humidity: 'monitoring.sensorType.humidity',
  Level: 'monitoring.sensorType.level',
  Load: 'monitoring.sensorType.load',
  Noise: 'monitoring.sensorType.noise',
  Power: 'monitoring.sensorType.power',
  SmallData: 'monitoring.sensorType.smalldata',
  Temperature: 'monitoring.sensorType.temperature',
  Text: 'monitoring.sensorType.text',
  Throughput: 'monitoring.sensorType.throughput',
  TimeSpan: 'monitoring.sensorType.timespan',
  Voltage: 'monitoring.sensorType.voltage',
};

/** The displayed name of a sensor type; the raw type when `t` is absent, the type has no key, or the key is untranslated. */
export function sensorTypeLabel(type: string, t?: (key: string) => string): string {
  const key = t ? TYPE_KEYS[type] : undefined;
  if (!key || !t) return type;
  const text = t(key);
  return text === key ? type : text;
}
