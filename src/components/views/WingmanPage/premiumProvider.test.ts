import { describe, expect, it } from 'vitest';
import type { WingmanStatus } from '../../../api/wingman';
import { premiumProvider } from './premiumProvider';

const status = (providers: WingmanStatus['providers']): WingmanStatus => ({ available: false, busy: false, provider: 'ollama', model: '', effort: 'medium', providers });

describe('premiumProvider', () => {
  it('picks an available non-local provider and ignores local or unavailable ones', () => {
    const cloud = { id: 'cloud-x', label: 'Cloud', available: true, models: [{ id: 'm', label: 'M' }] };
    expect(premiumProvider(status([{ id: 'ollama', label: 'L', available: true, models: [{ id: 'q', label: 'Q' }] }, cloud]))).toBe(cloud);
    expect(premiumProvider(status([{ ...cloud, available: false }]))).toBeNull();
    expect(premiumProvider(status([]))).toBeNull();
  });
});
