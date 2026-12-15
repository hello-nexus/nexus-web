import { describe, expect, it, vi } from 'vitest';

const tokenState = vi.hoisted(() => ({ token: 'tok-123' as string | null }));
vi.mock('./auth', () => ({
  getTokenSync: () => tokenState.token,
}));
vi.mock('./service', () => ({
  resolveHttp: (p: string) => `http://127.0.0.1:9400${p}`,
}));

import { storeMediaUrl } from './storeMedia';

describe('storeMediaUrl', () => {
  it('appends ?token= to /apps-api/ store and installed media URLs', () => {
    tokenState.token = 'tok 1';
    expect(storeMediaUrl('/apps-api/store/media/com.x.app/icon.png'))
      .toBe('http://127.0.0.1:9400/apps-api/store/media/com.x.app/icon.png?token=tok%201');
    expect(storeMediaUrl('/apps-api/store/local-media/com.x.app/shot.png?v=2'))
      .toBe('http://127.0.0.1:9400/apps-api/store/local-media/com.x.app/shot.png?v=2&token=tok%201');
    expect(storeMediaUrl('/apps-api/installed/com.x.app/asset/icon.svg'))
      .toBe('http://127.0.0.1:9400/apps-api/installed/com.x.app/asset/icon.svg?token=tok%201');
  });

  it('omits ?token= when no session token is available', () => {
    tokenState.token = null;
    expect(storeMediaUrl('/apps-api/store/media/com.x.app/icon.png'))
      .toBe('http://127.0.0.1:9400/apps-api/store/media/com.x.app/icon.png');
  });

  it('leaves external and non-apps-api URLs untouched', () => {
    tokenState.token = 'tok-123';
    expect(storeMediaUrl('https://assets.example/icon.svg')).toBe('https://assets.example/icon.svg');
    expect(storeMediaUrl('/shot.png')).toBe('/shot.png');
  });
});
