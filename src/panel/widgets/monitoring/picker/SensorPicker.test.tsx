import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SensorPicker, useSensorLookup } from './SensorPicker';

vi.mock('../../../../lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

// The native <select> stands in for the themed one: these tests exercise the picker's wiring, not the menu.
vi.mock('../../../../components/common/Select/Select', () => ({
  Select: ({ value, onChange, options, ariaLabel, placeholder }: {
    value: string; onChange: (v: string) => void; options?: { value: string; label: string; disabled?: boolean; warning?: boolean }[]; ariaLabel?: string; placeholder?: string;
  }) => (
    <select aria-label={ariaLabel} value={value} onChange={e => onChange(e.target.value)}>
      <option value="" data-testid={ariaLabel === 'monitoring.settings.sensor' ? 'placeholder' : undefined} data-placeholder={placeholder} />
      {(options ?? []).map(o => <option key={o.value} value={o.value} disabled={o.disabled} data-warning={o.warning ? '' : undefined}>{o.label}</option>)}
    </select>
  ),
}));

const sensor = (id: string, name: string, type: string, value: number, units: string) => ({
  id, name, type, value, units, formatted: `${value}${units}`, parent: { id: 'p', name: 'p' },
});

vi.mock('../../../../hooks/useSensors', async importOriginal => {
  const actual = await importOriginal<typeof import('../../../../hooks/useSensors')>();
  return {
    ...actual,
    useSensors: () => ({
      summary: [sensor('summary/cpu-temp', 'CPU Temperature', 'Temperature', 55, '°C')],
      cpu: [sensor('cpu/load/0', 'CPU Total', 'Load', 12, '%')],
      gpu: [], gpuModel: '', gpuComponents: [], memory: [], storage: [], storageComponents: {}, storageSensors: [],
      motherboard: [sensor('mb/fan/1', 'CPU Fan', 'Fan', 1700, 'RPM'), sensor('mb/temp/1', 'Board', 'Temperature', 40, '°C')],
      motherboardModel: '', cpuModel: '', gpuModels: [], memoryTotal: '',
    }),
  };
});
vi.mock('../../../../hooks/useSensorExtras', async importOriginal => ({
  EMPTY_SENSOR_EXTRAS: (await importOriginal<typeof import('../../../../hooks/useSensorExtras')>()).EMPTY_SENSOR_EXTRAS,
  useSensorExtras: () => ({ batteries: [], nics: [], coolers: [], psus: [], nvmeStorage: [], fanSensors: [], embeddedControllers: [], memoryModules: [] }),
}));

function Harness(props: Omit<React.ComponentProps<typeof SensorPicker>, 'lookup'>) {
  const lookup = useSensorLookup();
  return <SensorPicker lookup={lookup} {...props} />;
}

const sensorSelect = () => screen.getByLabelText('monitoring.settings.sensor') as HTMLSelectElement;
const categorySelect = () => screen.getByLabelText('monitoring.settings.device') as HTMLSelectElement;

describe('SensorPicker automatic option', () => {
  it('lists the automatic option first', () => {
    render(<Harness category="motherboard" sensor="mb/fan/1" onChange={vi.fn()} sensorTypes={['Fan']} automatic={{ label: 'Auto', active: false, onSelect: vi.fn() }} />);
    const labels = Array.from(sensorSelect().options).map(o => o.textContent).filter(Boolean);
    expect(labels[0]).toBe('Auto');
  });

  it('shows the automatic option selected while active', () => {
    render(<Harness category="motherboard" sensor="" onChange={vi.fn()} automatic={{ label: 'Auto', active: true, onSelect: vi.fn() }} />);
    expect(sensorSelect().selectedOptions[0].textContent).toBe('Auto');
  });

  it('choosing it calls onSelect and not onChange', () => {
    const onChange = vi.fn();
    const onSelect = vi.fn();
    render(<Harness category="motherboard" sensor="mb/fan/1" onChange={onChange} automatic={{ label: 'Auto', active: false, onSelect }} />);
    fireEvent.change(sensorSelect(), { target: { value: Array.from(sensorSelect().options).find(o => o.textContent === 'Auto')!.value } });
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('changing the category while automatic sends a concrete sensor', () => {
    const onChange = vi.fn();
    const onSelect = vi.fn();
    render(<Harness category="motherboard" sensor="" onChange={onChange} automatic={{ label: 'Auto', active: true, onSelect }} />);
    fireEvent.change(categorySelect(), { target: { value: 'cpu' } });
    expect(onChange).toHaveBeenCalledWith({ category: 'cpu', sensor: 'cpu/load/0' }, expect.anything());
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('adds no option when the prop is absent', () => {
    render(<Harness category="motherboard" sensor="mb/fan/1" onChange={vi.fn()} />);
    expect(Array.from(sensorSelect().options).some(o => o.textContent === 'Auto')).toBe(false);
  });
});

describe('SensorPicker categories filter', () => {
  it('keeps the current category even when the filter omits it', () => {
    render(<Harness category="cpu" sensor="cpu/load/0" onChange={vi.fn()} categories={[]} />);
    expect(categorySelect().selectedOptions[0].value).toBe('cpu');
  });

  it('offers only the listed categories besides the current one', () => {
    render(<Harness category="cpu" sensor="cpu/load/0" onChange={vi.fn()} categories={['motherboard']} />);
    const values = Array.from(categorySelect().options).map(o => o.value).filter(Boolean);
    expect(values.sort()).toEqual(['cpu', 'motherboard']);
  });
});

describe('SensorPicker unavailable sensors', () => {
  const tracked = (id: string) => (_c: string, o: { value: string }) => o.value === id;

  it('lists an unavailable sensor disabled with the suffix, and keeps others enabled', () => {
    render(<Harness category="motherboard" sensor="mb/temp/1" onChange={vi.fn()} isUnavailable={tracked('mb/fan/1')} unavailableSuffix="Already tracked" />);
    const fan = Array.from(sensorSelect().options).find(o => o.value === 'mb/fan/1')!;
    expect(fan.disabled).toBe(true);
    expect(fan.textContent).toContain('(Already tracked)');
    expect(Array.from(sensorSelect().options).find(o => o.value === 'mb/temp/1')!.disabled).toBe(false);
  });

  it('a category change picks the first sensor that is not unavailable', () => {
    const onChange = vi.fn();
    render(<Harness category="cpu" sensor="cpu/load/0" onChange={onChange} isUnavailable={tracked('mb/fan/1')} />);
    fireEvent.change(categorySelect(), { target: { value: 'motherboard' } });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).toEqual({ category: 'motherboard', sensor: 'mb/temp/1' });
  });

  it('a category whose sensors are all unavailable is disabled and selects nothing', () => {
    const onChange = vi.fn();
    render(<Harness category="cpu" sensor="cpu/load/0" onChange={onChange} isUnavailable={(c, o) => c === 'motherboard' && o.value.startsWith('mb/')} />);
    expect(Array.from(categorySelect().options).find(o => o.value === 'motherboard')!.disabled).toBe(true);
    fireEvent.change(categorySelect(), { target: { value: 'motherboard' } });
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('SensorPicker with a caller source', () => {
  const source = {
    categories: ['quick', 'gpu', 'igpu'],
    optionsFor: (c: string) => (c === 'quick' ? [{ value: 'm:fps', label: 'FPS' }] : c === 'gpu' ? [{ value: 'g/load', label: 'Core (Load)' }] : [{ value: 'i/load', label: 'Core (Load)' }]),
  };

  it('offers the source categories under the monitoring labels, and its options', () => {
    render(<SensorPicker source={source} category="gpu" sensor="g/load" onChange={vi.fn()} />);
    expect(Array.from(categorySelect().options).map(o => o.textContent).filter(Boolean)).toEqual([
      'monitoring.settings.category.quick', 'monitoring.settings.category.gpu', 'monitoring.settings.category.igpu',
    ]);
    expect(sensorSelect().value).toBe('g/load');
  });

  it('picks the first option of a new category, with no resolved sensor', () => {
    const onChange = vi.fn();
    render(<SensorPicker source={source} category="gpu" sensor="g/load" onChange={onChange} />);
    fireEvent.change(categorySelect(), { target: { value: 'quick' } });
    expect(onChange).toHaveBeenCalledWith({ category: 'quick', sensor: 'm:fps' }, undefined);
  });

  it('says a stored source the list lacks is missing, as a chosen warning row, but not before the source has loaded', () => {
    const onChange = vi.fn();
    const { unmount } = render(<SensorPicker source={source} category="gpu" sensor="gone" onChange={onChange} />);
    const chosen = sensorSelect().selectedOptions[0];
    expect(chosen.textContent).toBe('monitoring.sensorMissing');
    expect(chosen).toHaveAttribute('data-warning');
    fireEvent.change(sensorSelect(), { target: { value: chosen.value } });
    expect(onChange).not.toHaveBeenCalled();
    unmount();
    render(<SensorPicker source={{ categories: [], optionsFor: () => [] }} category="gpu" sensor="gone" onChange={vi.fn()} />);
    expect(screen.getByTestId('placeholder')).toHaveAttribute('data-placeholder', 'lighting.sensor.unavailable');
    expect(screen.queryByText('monitoring.sensorMissing')).toBeNull();
  });

  it('shows no missing row while the automatic choice is active', () => {
    render(<SensorPicker source={source} category="gpu" sensor="gone" onChange={vi.fn()} automatic={{ label: 'Auto', active: true, onSelect: vi.fn() }} />);
    expect(sensorSelect().selectedOptions[0].textContent).toBe('Auto');
    expect(screen.queryByText('monitoring.sensorMissing')).toBeNull();
  });

  it('never offers a category it has no label for', () => {
    render(<SensorPicker source={{ categories: ['quick'], optionsFor: () => [{ value: 'm:fps', label: 'FPS' }] }} category="hologram" sensor="x" onChange={vi.fn()} />);
    expect(Array.from(categorySelect().options).map(o => o.value).filter(Boolean)).toEqual(['quick']);
  });
});
