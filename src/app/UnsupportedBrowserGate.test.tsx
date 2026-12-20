import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UnsupportedBrowserGate } from './UnsupportedBrowserGate';
import { clearToken, getToken, getUnsupportedBrowser } from '../api/auth';

vi.mock('../lib/i18n', () => ({
  useTranslation: () => ({
    language: 'en',
    t: (key: string, params?: Record<string, string | number>) =>
      params ? `${key} ${Object.values(params).join('|')}` : key,
  }),
}));

// The test page is not served from the service port, which would read as a remote origin that never pairs.
vi.mock('../api/service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/service')>()),
  isRemoteOrigin: false,
}));

function respond(status: number, body: unknown) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })));
}

describe('UnsupportedBrowserGate', () => {
  beforeEach(() => {
    localStorage.clear();
    clearToken();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('replaces the dashboard with the supported browsers when /pair refuses this browser, and restores it after a pair', async () => {
    render(<UnsupportedBrowserGate><div>dashboard</div></UnsupportedBrowserGate>);
    expect(screen.getByText('dashboard')).toBeTruthy();

    respond(403, { error: true, msg: 'x', code: 'unsupported_browser', supportedBrowsers: ['Google Chrome', 'Firefox'] });
    await act(async () => { await getToken(); });
    expect(screen.queryByText('dashboard')).toBeNull();
    expect(screen.getByText('app.unsupportedBrowser.title')).toBeTruthy();
    expect(screen.getByText('app.unsupportedBrowser.body Google Chrome and Firefox')).toBeTruthy();

    respond(200, { token: 'tok' });
    await act(async () => { await getToken(); });
    expect(screen.getByText('dashboard')).toBeTruthy();
    expect(getUnsupportedBrowser()).toBeNull();
  });

  it('keeps the dashboard for any other pairing refusal', async () => {
    render(<UnsupportedBrowserGate><div>dashboard</div></UnsupportedBrowserGate>);
    respond(403, { error: true, msg: 'Non-interactive sessions cannot pair with Nexus.' });
    await act(async () => { await getToken(); });
    expect(screen.getByText('dashboard')).toBeTruthy();
    expect(getUnsupportedBrowser()).toBeNull();
  });
});
