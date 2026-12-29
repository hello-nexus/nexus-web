// Frozen fixture for the add-widget catalog tile: the live widget reads the extras topic.
import type { ExtrasComponent } from '../../../hooks/useSensorExtras';
import type { HardwareSensor } from '../../../hooks/useSensors';

function device(key: string, name: string, percent: number | null, charging: boolean, state: number): ExtrasComponent {
  const id = `battery/peripheral/${key}`;
  const parent = { id, name };
  const sensors: HardwareSensor[] = [];
  if (percent !== null) {
    sensors.push({ id: `${id}/level`, name: 'Charge Level', type: 'Level', value: percent, units: '%', formatted: charging ? 'Charging' : `${percent}%`, ...(charging ? { charging: true } : {}), parent });
  }
  sensors.push({ id: `${id}/charging`, name: 'Charge State', type: 'Text', value: charging ? 1 : 0, units: '', formatted: charging ? 'Charging' : 'Discharging', parent });
  sensors.push({ id: `${id}/status`, name: 'Status', type: 'Text', value: state, units: '', formatted: 'Connected', parent });
  return { id, name, sensors };
}

export const BATTERIES_PREVIEW: ExtrasComponent[] = [
  device('logitech-gpro', 'Logitech G Pro X Superlight', 61, false, 0),
  device('logitech-g915', 'Logitech G915', 99, false, 0),
  device('xbox-controller', 'Xbox Wireless Controller', 40, true, 0),
  device('logitech-g903', 'Logitech G903', 27, false, 1),
];
