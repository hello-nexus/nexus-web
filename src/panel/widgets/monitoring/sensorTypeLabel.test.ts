import { describe, it, expect } from 'vitest';
import en from '../../../locales/en.json';
import { sensorTypeLabel } from './sensorTypeLabel';

const t = (key: string) => `<${key}>`;

describe('sensorTypeLabel', () => {
  it('translates a known type', () => {
    expect(sensorTypeLabel('Level', t)).toBe('<monitoring.sensorType.level>');
    expect(sensorTypeLabel('SmallData', t)).toBe('<monitoring.sensorType.smalldata>');
  });

  it('keeps the raw type without a translator, for an unknown type, or when the key is untranslated', () => {
    expect(sensorTypeLabel('Level')).toBe('Level');
    expect(sensorTypeLabel('Mystery', t)).toBe('Mystery');
    expect(sensorTypeLabel('Level', key => key)).toBe('Level');
  });

  it('only names keys the locale files define', () => {
    const types = ['Clock', 'Conductivity', 'Control', 'Current', 'Data', 'Energy', 'Factor', 'Fan', 'Flow', 'Frequency', 'Humidity', 'Level', 'Load', 'Noise', 'Power', 'SmallData', 'Temperature', 'Text', 'Throughput', 'TimeSpan', 'Voltage'];
    for (const type of types) {
      const key = sensorTypeLabel(type, k => `<${k}>`).slice(1, -1);
      expect((en as Record<string, string>)[key], type).toBeTruthy();
    }
  });
});
