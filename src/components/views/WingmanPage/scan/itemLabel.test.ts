import { describe, expect, it } from 'vitest';
import { FIXTURE_ITEMS } from './scanFixtures';
import { isTechnical, itemLabel, plainDescription, titleMap } from './itemLabel';

const t = (key: string, params?: Record<string, string | number>) => (params ? `${key} ${JSON.stringify(params)}` : key);
const item = (name: string) => FIXTURE_ITEMS.find(i => i.name === name)!;

describe('itemLabel', () => {
  it('keeps a real product name as the title, with its explanation below', () => {
    expect(isTechnical(item('HikCentral Lite'))).toBe(false);
    expect(itemLabel(item('HikCentral Lite'), t)).toEqual({ title: 'HikCentral Lite', tech: null, detail: 'Hikvision camera and video management server suite' });
  });

  it('leads with the explanation for a task and shows the technical name as secondary text', () => {
    expect(isTechnical(item('SoftLandingRefreshForExpirationTask'))).toBe(true);
    expect(itemLabel(item('SoftLandingRefreshForExpirationTask'), t)).toEqual({ title: 'Windows tips and promotion refresh task', tech: 'SoftLandingRefreshForExpirationTask', detail: '' });
  });

  it('describes an unexplained item by its kind, with the publisher only when it is known', () => {
    const rtk = item('RtkAudUService');
    expect(plainDescription(rtk, t)).toBe('wingman.scan.describe.startup.unknown');
    expect(plainDescription({ ...rtk, publisher: 'Realtek', kinds: ['service', 'startup'] }, t)).toBe('wingman.scan.describe.service {"publisher":"Realtek"}');
    expect(itemLabel(rtk, t).title).toBe('wingman.scan.describe.startup.unknown');
    expect(itemLabel(rtk, t).tech).toBe('RtkAudUService');
  });

  it('puts the status line (pending, local) under the title when there is no explanation', () => {
    expect(itemLabel(item('RtkAudUService'), t, 'looking').detail).toBe('looking');
    expect(itemLabel({ ...item('NZXT CAM'), ai: undefined }, t, 'looking').detail).toBe('looking');
    expect(itemLabel({ ...item('NZXT CAM'), ai: undefined }, t).detail).toBe('wingman.scan.describe.app {"publisher":"NZXT"}');
  });

  it('maps each item to the title a list without room for the technical name shows', () => {
    const titles = titleMap(FIXTURE_ITEMS, t);
    expect(titles.get('microsoft|softlanding refresh task')).toBe('Windows tips and promotion refresh task');
    expect(titles.get('nzxt|nzxt cam')).toBe('NZXT CAM');
  });
});
