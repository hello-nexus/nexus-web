import { describe, expect, it } from 'vitest';
import { visibleTabs } from './tabAccess';

describe('visibleTabs', () => {
  it('gives a specialist and an unknown role the claim tab only', () => {
    expect(visibleTabs('specialist')).toEqual(['claim']);
    expect(visibleTabs(null)).toEqual(['claim']);
  });

  it('gives each admin role the tabs its API routes allow', () => {
    expect(visibleTabs('owner')).toEqual(['claim', 'reps', 'devices', 'audit']);
    expect(visibleTabs('admin')).toEqual(['claim', 'reps', 'devices', 'audit']);
    expect(visibleTabs('supervisor')).toEqual(['claim', 'reps', 'devices', 'audit']);
    expect(visibleTabs('auditor')).toEqual(['claim', 'reps', 'audit']);
  });
});
