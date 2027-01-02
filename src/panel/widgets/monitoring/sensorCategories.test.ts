// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { HardwareSensor, SensorState } from '../../../hooks/useSensors';
import type { SensorExtras } from '../../../hooks/useSensorExtras';
import { EMPTY_SENSOR_EXTRAS } from '../../../hooks/useSensorExtras';
import { extrasSensorsForDevice, fanProbeAlias, FPS_SENSOR_TEMPLATE, gpu2Components, gpu2Sensors, igpuComponents, igpuSensors, SENSOR_CATEGORIES, sensorCaptionName, sensorsForCategory, smartSensorDrive, smartStorageSensors, storageSensorLabel } from './sensorCategories';

function sensor(partial: Partial<HardwareSensor> & { id: string; name: string; type: string }): HardwareSensor {
  return { value: 0, units: '', formatted: '', parent: { id: '', name: '' }, ...partial };
}

const EMPTY_SENSORS: SensorState = {
  summary: [], cpu: [], gpu: [], gpuModel: '', gpuComponents: [], memory: [], storage: [], storageComponents: {},
  storageSensors: [], motherboard: [], motherboardModel: '', cpuModel: '', gpuModels: [], memoryTotal: '',
};

describe('SENSOR_CATEGORIES', () => {
  it('is exactly quick, cpu, gpu, memory, motherboard, storage, network, fps in that order', () => {
    expect(SENSOR_CATEGORIES).toEqual(['quick', 'cpu', 'gpu', 'memory', 'motherboard', 'storage', 'network', 'fps']);
  });
});

describe('sensorsForCategory', () => {
  it('resolves quick/cpu/gpu/memory/motherboard/storage straight from SensorState', () => {
    const sensors: SensorState = {
      ...EMPTY_SENSORS,
      summary: [sensor({ id: 'summary/cpu-temp', name: 'CPU Temperature', type: 'Temperature' })],
      cpu: [sensor({ id: 'cpu-total', name: 'CPU Total', type: 'Load' })],
      gpu: [sensor({ id: 'gpu-core', name: 'GPU Core', type: 'Load' })],
      memory: [sensor({ id: 'mem-usage', name: 'Memory Usage', type: 'Load' })],
      motherboard: [
        sensor({ id: 'fan-1', name: 'Fan 1', type: 'Fan' }),
        sensor({ id: 'vrm-temp', name: 'VRM Temperature', type: 'Temperature' }),
      ],
      storageSensors: [sensor({ id: 'storage/C/used', name: 'Drive C Used', type: 'Data' })],
    };

    expect(sensorsForCategory('quick', sensors, [], [])).toEqual(sensors.summary);
    expect(sensorsForCategory('cpu', sensors, [], [])).toEqual(sensors.cpu);
    expect(sensorsForCategory('gpu', sensors, [], [])).toEqual(sensors.gpu);
    expect(sensorsForCategory('memory', sensors, [], [])).toEqual(sensors.memory);
    // Motherboard returns the FULL sensor set, not just Fan-typed ones.
    expect(sensorsForCategory('motherboard', sensors, [], [])).toEqual(sensors.motherboard);
    expect(sensorsForCategory('motherboard', sensors, [], [])).toHaveLength(2);
    expect(sensorsForCategory('storage', sensors, [], [])).toEqual(sensors.storageSensors);
  });

  it('resolves network from the passed-in networkSensors list', () => {
    const networkSensors = [sensor({ id: 'network-total', name: 'Network Total', type: 'Rate' })];
    expect(sensorsForCategory('network', EMPTY_SENSORS, networkSensors, [])).toBe(networkSensors);
  });

  it('resolves fps from live fpsSensors when present', () => {
    const fpsSensors = [sensor({ id: 'fps/current', name: 'FPS', type: 'Framerate', value: 144 })];
    expect(sensorsForCategory('fps', EMPTY_SENSORS, [], fpsSensors)).toBe(fpsSensors);
  });

  it('falls back to FPS_SENSOR_TEMPLATE so FPS + Frame Time always list, even with no live capture', () => {
    expect(sensorsForCategory('fps', EMPTY_SENSORS, [], [])).toBe(FPS_SENSOR_TEMPLATE);
    expect(FPS_SENSOR_TEMPLATE.map(s => s.id)).toEqual(['fps/current', 'fps/frame-time']);
    expect(FPS_SENSOR_TEMPLATE.map(s => s.name)).toEqual(['FPS', 'Frame Time']);
    expect(FPS_SENSOR_TEMPLATE.map(s => s.type)).toEqual(['Framerate', 'FrameTime']);
  });
});

// smartStorageSensors and extrasSensorsForDevice are widget-only: neither is
// part of sensorsForCategory/SENSOR_CATEGORIES, so the Tryx overlay picker
// (which mirrors SENSOR_CATEGORIES exactly) can never resolve them.
describe('smartStorageSensors', () => {
  it('flattens sensors from smart/*-keyed storage components only', () => {
    const sensors: SensorState = {
      ...EMPTY_SENSORS,
      storageComponents: {
        C: { id: 'C', name: 'Drive C', capacity: '1 TB', freeSpace: '500 GB', usedSpace: '500 GB', usedPercentage: '50' },
        'smart/nvme/0': {
          id: 'smart/nvme/0', name: 'Test NVMe', capacity: '', freeSpace: '', usedSpace: '', usedPercentage: '',
          sensors: [sensor({ id: '/nvme/0/temperature/0', name: 'Composite Temperature', type: 'Temperature' })],
        },
      },
    };
    expect(smartStorageSensors(sensors).map(s => s.id)).toEqual(['/nvme/0/temperature/0']);
  });

  it('returns an empty array when no smart/* component is present', () => {
    expect(smartStorageSensors(EMPTY_SENSORS)).toEqual([]);
  });
});

describe('extrasSensorsForDevice', () => {
  const extras: SensorExtras = {
    ...EMPTY_SENSOR_EXTRAS,
    memoryModules: [{ id: '/memory/dimm/0', name: 'DIMM 0', sensors: [sensor({ id: 'dimm-temp', name: 'DIMM #0', type: 'Temperature' })] }],
    batteries: [{ id: 'battery/0', name: 'Battery', sensors: [sensor({ id: 'battery-charge', name: 'Charge Level', type: 'Level' })] }],
  };

  it('resolves each extras-topic device to its own flattened sensor list', () => {
    expect(extrasSensorsForDevice('memoryModule', extras).map(s => s.id)).toEqual(['dimm-temp']);
    expect(extrasSensorsForDevice('battery', extras).map(s => s.id)).toEqual(['battery-charge']);
    expect(extrasSensorsForDevice('cooler', extras)).toEqual([]);
    expect(extrasSensorsForDevice('psu', extras)).toEqual([]);
    expect(extrasSensorsForDevice('embeddedController', extras)).toEqual([]);
  });

  it('returns an empty array for a non-extras device', () => {
    expect(extrasSensorsForDevice('cpu', extras)).toEqual([]);
    expect(extrasSensorsForDevice('smart', extras)).toEqual([]);
  });
});

describe('igpuComponents / igpuSensors', () => {
  const dCore = sensor({ id: '/gpu-nvidia/0/temperature/0', name: 'GPU Core', type: 'Temperature' });
  const iCore = sensor({ id: '/gpu-amd/0/temperature/0', name: 'GPU Core', type: 'Temperature' });
  const iSoc = sensor({ id: '/gpu-amd/0/temperature/1', name: 'GPU VR SoC', type: 'Temperature' });
  const igpu = { id: '/gpu-amd/0', name: 'AMD Radeon(TM) Graphics', integrated: true, sensors: [iCore, iSoc] };
  const dgpu = { id: '/gpu-nvidia/0', name: 'NVIDIA GeForce RTX 5080', integrated: false, sensors: [dCore] };

  it('is the integrated card beside a discrete primary, and the gpu category stays the primary alone', () => {
    const sensors: SensorState = { ...EMPTY_SENSORS, gpu: dgpu.sensors, gpuComponents: [igpu, dgpu] };
    expect(igpuComponents(sensors)).toEqual([igpu]);
    expect(igpuSensors(sensors).map(s => s.id)).toEqual([iCore.id, iSoc.id]);
    expect(sensorsForCategory('gpu', sensors, [], [])).toBe(dgpu.sensors);
  });

  it('is empty on an iGPU-only box, where the gpu category already is the iGPU', () => {
    expect(igpuComponents({ ...EMPTY_SENSORS, gpu: igpu.sensors, gpuComponents: [igpu] })).toEqual([]);
  });

  it('still lists the iGPU when it is picked as the preferred (primary) GPU, so igpu slots keep resolving', () => {
    expect(igpuComponents({ ...EMPTY_SENSORS, gpu: igpu.sensors, gpuComponents: [igpu, dgpu] })).toEqual([igpu]);
  });

  it('is empty on a discrete-only box', () => {
    expect(igpuComponents({ ...EMPTY_SENSORS, gpu: dgpu.sensors, gpuComponents: [dgpu] })).toEqual([]);
  });
});

describe('gpu2Components / gpu2Sensors', () => {
  const aCore = sensor({ id: '/gpu-nvidia/0/temperature/0', name: 'GPU Core', type: 'Temperature' });
  const bCore = sensor({ id: '/gpu-nvidia/1/temperature/0', name: 'GPU Core', type: 'Temperature' });
  const bHot = sensor({ id: '/gpu-nvidia/1/temperature/1', name: 'GPU Hot Spot', type: 'Temperature' });
  const iCore = sensor({ id: '/gpu-amd/0/temperature/0', name: 'GPU Core', type: 'Temperature' });
  // Two identical cards: only the sensor ids tell them apart.
  const cardA = { id: '/gpu-nvidia/0', name: 'NVIDIA GeForce RTX 5080', integrated: false, sensors: [aCore] };
  const cardB = { id: '/gpu-nvidia/1', name: 'NVIDIA GeForce RTX 5080', integrated: false, sensors: [bCore, bHot] };
  const igpu = { id: '/gpu-amd/0', name: 'AMD Radeon(TM) Graphics', integrated: true, sensors: [iCore] };

  it('is every discrete card but the primary, split by sensor id even when the names match', () => {
    const sensors: SensorState = { ...EMPTY_SENSORS, gpu: cardA.sensors, gpuComponents: [cardA, cardB, igpu] };
    expect(gpu2Components(sensors)).toEqual([cardB]);
    expect(gpu2Sensors(sensors).map(s => s.id)).toEqual([bCore.id, bHot.id]);
    // The preference flipped to card B: card A becomes the second card.
    expect(gpu2Components({ ...sensors, gpu: cardB.sensors })).toEqual([cardA]);
  });

  it('never holds the integrated card, and is empty with a single discrete card', () => {
    expect(gpu2Components({ ...EMPTY_SENSORS, gpu: cardA.sensors, gpuComponents: [cardA, igpu] })).toEqual([]);
    expect(gpu2Components({ ...EMPTY_SENSORS, gpu: cardA.sensors, gpuComponents: [cardA] })).toEqual([]);
  });

  it('reaches the discrete card when the iGPU is the preferred primary', () => {
    expect(gpu2Components({ ...EMPTY_SENSORS, gpu: igpu.sensors, gpuComponents: [igpu, cardA] })).toEqual([cardA]);
  });
});

describe('storage drive labels', () => {
  const drive = (id: string, name: string, mount: string) => ({
    id,
    name,
    capacity: '',
    freeSpace: '',
    usedSpace: '',
    usedPercentage: '',
    sensors: ['Used', 'Free', 'Usage'].map(n =>
      sensor({ id: `storage/${id}/${n.toLowerCase()}`, name: n, type: 'Data', parent: { id: '', name: mount } })),
  });
  const sensors: SensorState = {
    ...EMPTY_SENSORS,
    storageComponents: {
      'C:': drive('C:', 'C:', 'C:'),
      'D:': drive('D:', 'Games (D:)', 'D:'),
      '/': drive('/', 'Macintosh HD', '/'),
      'smart/x': drive('smart/x', 'Samsung SSD', 'smart/x'),
    },
  };

  it('prefixes the drive and keeps names that already carry the mount', () => {
    expect(storageSensorLabel(sensors, sensors.storageComponents['C:'].sensors![0])).toBe('C: Used');
    expect(storageSensorLabel(sensors, sensors.storageComponents['D:'].sensors![1])).toBe('Games (D:) Free');
  });

  it('appends the mount when the component name is only a volume label', () => {
    expect(storageSensorLabel(sensors, sensors.storageComponents['/'].sensors![2])).toBe('Macintosh HD (/) Usage');
  });

  it('gives each drive a distinct label for the same sensor name', () => {
    const labels = ['C:', 'D:', '/'].map(k => storageSensorLabel(sensors, sensors.storageComponents[k].sensors![0]));
    expect(new Set(labels).size).toBe(3);
  });

  it('falls back to the plain name when the drive is unknown', () => {
    expect(storageSensorLabel(EMPTY_SENSORS, sensor({ id: 'x', name: 'Used', type: 'Data' }))).toBe('Used');
  });

  it('sensorCaptionName qualifies storage only', () => {
    const s = sensors.storageComponents['C:'].sensors![0];
    expect(sensorCaptionName('storage', sensors, s)).toBe('C: Used');
    expect(sensorCaptionName('cpu', sensors, s)).toBe('Used');
    expect(sensorCaptionName('storage', sensors, undefined)).toBeUndefined();
  });
});

describe('smartSensorDrive', () => {
  const comp = (id: string, name: string, sensorId: string) => ({
    id, name, capacity: '', freeSpace: '', usedSpace: '', usedPercentage: '',
    sensors: [sensor({ id: sensorId, name: 'Data Written (24 h)', type: 'Data' })],
  });
  const state = (components: Record<string, ReturnType<typeof comp>>): SensorState => ({ ...EMPTY_SENSORS, storageComponents: components });

  it('leaves a unique drive name alone', () => {
    const sensors = state({ 'smart/nvme/0': comp('smart/nvme/0', 'Samsung SSD 990 PRO 2TB', '/nvme/0/w') });
    expect(smartSensorDrive(sensors, sensors.storageComponents['smart/nvme/0'].sensors![0])).toBe('Samsung SSD 990 PRO 2TB');
  });

  it('numbers same-named drives by component id order, independent of insertion order', () => {
    const sensors = state({
      'smart/nvme/10': comp('smart/nvme/10', 'Samsung SSD 990 PRO 2TB', '/nvme/10/w'),
      'smart/nvme/2': comp('smart/nvme/2', 'Samsung SSD 990 PRO 2TB', '/nvme/2/w'),
      'smart/nvme/3': comp('smart/nvme/3', 'Other', '/nvme/3/w'),
    });
    const drive = (k: string) => smartSensorDrive(sensors, sensors.storageComponents[k].sensors![0]);
    expect(drive('smart/nvme/2')).toBe('Samsung SSD 990 PRO 2TB (1)');
    expect(drive('smart/nvme/10')).toBe('Samsung SSD 990 PRO 2TB (2)');
    expect(drive('smart/nvme/3')).toBe('Other');
  });
});

describe('fanProbeAlias', () => {
  const extras: SensorExtras = {
    ...EMPTY_SENSOR_EXTRAS,
    coolers: [{ id: '/nzxt/kraken', name: 'NZXT Kraken', sensors: [
      sensor({ id: '/nzxt/kraken/fan/0', name: 'Pump', type: 'Fan' }),
      sensor({ id: '/nzxt/kraken/fan/1', name: 'Fans', type: 'Fan' }),
      sensor({ id: '/nzxt/kraken/temperature/0', name: 'Liquid', type: 'Temperature' }),
    ] }],
    fanSensors: [
      { id: 'corsair', name: 'Corsair iCUE LINK', sensors: [
        sensor({ id: 'corsair:ch3:temp', name: 'QX fan (Port 3)', type: 'Temperature' }),
      ] },
      { id: 'lianli:hub', name: 'Lian Li SL', sensors: [
        sensor({ id: 'lianli:hub:port0', name: 'Pump', type: 'Fan' }),
        sensor({ id: 'lianli:hub:port1', name: 'Fans', type: 'Fan' }),
        sensor({ id: 'lianli:hub:port2', name: 'Liquid', type: 'Fan' }),
      ] },
    ],
  };

  it('reads a cooler key that names a fan probe through the fan sensors', () => {
    expect(fanProbeAlias('cooler', 'corsair:ch3:temp', extras)).toBe('fanSensors');
    expect(fanProbeAlias('cooler', 'iCUE LINK QX RGB probe (Port 3)', extras)).toBe('fanSensors');
  });

  it.each(['Pump', 'Fans', 'Liquid', 'lianli:hub:port0'])('keeps cooler key %s on the cooler list beside a fan speed row of that name', key => {
    expect(fanProbeAlias('cooler', key, extras)).toBe('cooler');
  });

  it('leaves other categories and empty keys alone', () => {
    expect(fanProbeAlias('fanSensors', 'Pump', extras)).toBe('fanSensors');
    expect(fanProbeAlias('cooler', '', extras)).toBe('cooler');
  });
});
