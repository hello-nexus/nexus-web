import { describe, expect, it } from 'vitest';
import { categoryForMetricGroup, categoryOfSensorId, pickerStateFor, PICKER_CATEGORIES, serviceSensorId } from './perfOverlaySensorMap';
import { metricItem, SOURCES } from './perfOverlayFixtures';

const listFor = (category: string) => (category === 'gpu' ? [{ value: 'gpu/0/fan/1', label: 'GPU Fan 1' }] : category === 'motherboard' ? [{ value: 'mb/fan/3', label: 'System Fan 3' }] : []);

describe('picker categories', () => {
  it('offers only the categories built from the hardware list itself', () => {
    expect(PICKER_CATEGORIES).toEqual(['cpu', 'gpu', 'memory', 'motherboard', 'storage']);
  });

  it('opens a metric on the category of its group', () => {
    expect(categoryForMetricGroup('gpu')).toBe('gpu');
    expect(categoryForMetricGroup('memory')).toBe('memory');
    expect(categoryForMetricGroup('fps')).toBe('cpu');
    expect(categoryForMetricGroup(undefined)).toBe('cpu');
  });

  it('finds the category that lists a stored sensor id, or none', () => {
    expect(categoryOfSensorId('mb/fan/3', listFor)).toBe('motherboard');
    expect(categoryOfSensorId('nope', listFor)).toBeNull();
  });

  it('describes an item for the picker', () => {
    expect(pickerStateFor(metricItem('a', 'gpu.fan', 'GPU'), SOURCES, listFor)).toEqual({ category: 'gpu', sensor: '' });
    expect(pickerStateFor({ id: 's', label: 'FAN', sensor: 'mb/fan/3', show: 'number', color: null }, SOURCES, listFor)).toEqual({ category: 'motherboard', sensor: 'mb/fan/3' });
  });
});

describe('a row with both', () => {
  it('opens on its sensor override, and on its metric group when the override is null', () => {
    const both = { ...metricItem('a', 'gpu.fan', 'GPU'), sensor: 'mb/fan/3' };
    expect(pickerStateFor(both, SOURCES, listFor)).toEqual({ category: 'motherboard', sensor: 'mb/fan/3' });
    expect(pickerStateFor({ ...both, sensor: null }, SOURCES, listFor)).toEqual({ category: 'gpu', sensor: '' });
  });
});

describe('serviceSensorId', () => {
  const resolved = { name: 'System Fan 3', type: 'Fan', parent: { id: 'x', name: 'z790 board' } };

  it('keeps an id the service lists', () => {
    expect(serviceSensorId('gpu/0/fan/1', undefined, SOURCES)).toBe('gpu/0/fan/1');
  });

  it('maps an id the service does not list through the hardware and sensor name', () => {
    expect(serviceSensorId('other-id', resolved, SOURCES)).toBe('mb/fan/3');
  });

  it('refuses a choice it cannot match, and everything before the sources arrive', () => {
    expect(serviceSensorId('other-id', { ...resolved, name: 'Missing' }, SOURCES)).toBeNull();
    expect(serviceSensorId('other-id', undefined, SOURCES)).toBeNull();
    expect(serviceSensorId('gpu/0/fan/1', undefined, null)).toBeNull();
  });
});
