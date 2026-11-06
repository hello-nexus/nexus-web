import { afterEach, describe, expect, it, vi } from 'vitest';
import { newWingmanAskId } from './wingmanAskId';

describe('newWingmanAskId', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('is plain, within the service limit and different each time', () => {
    const a = newWingmanAskId();
    expect(a).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
    expect(newWingmanAskId()).not.toBe(a);
  });

  it('still works where crypto.randomUUID is unavailable (plain HTTP on a LAN)', () => {
    vi.stubGlobal('crypto', {});
    expect(newWingmanAskId()).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
  });
});
