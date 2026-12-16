import { afterEach, describe, expect, it, vi } from 'vitest';
import { getAssistTransport, isAssistMode, ASSIST_URL_ORIGIN, type AssistContextLike, type AssistTransportLike } from '../../api/assistTransport';

vi.mock('../../app/Dashboard', () => ({ Dashboard: () => null }));
vi.mock('../../styles/variables.scss', () => ({}));
vi.mock('../../styles/global.scss', () => ({}));

const CONTEXT: AssistContextLike = {
  sessionId: '44444444-4444-4444-8444-444444444444',
  brandId: 'ibuypower',
  brandName: 'iBUYPOWER',
  reportedManufacturer: 'iBUYPOWER',
  reportedModel: 'Y70',
  proofLevel: 1,
  webCommit: 'd'.repeat(40),
  serviceVersion: '2.4.0',
};

function transport() {
  const request = vi.fn(async () => new Response('{}'));
  return {
    request,
    t: {
      sessionId: CONTEXT.sessionId, brandId: 'ibuypower', brandName: 'iBUYPOWER', webCommit: CONTEXT.webCommit, bundleIntegrityDigest: 'sha384-x',
      request,
      sendLiveFrame: async () => undefined,
      onLiveMessage: () => () => undefined,
      sendUiFrame: async () => undefined,
      onUiFrame: () => () => undefined,
      endSession: async () => undefined,
    } as AssistTransportLike,
  };
}

describe('Assist dashboard entry (mount)', () => {
  const nativeFetch = window.fetch;
  afterEach(() => { window.fetch = nativeFetch; });

  it('installs the transport, keeps storage in memory and routes service URLs through the session, then restores everything', async () => {
    const { mount } = await import('./entry');
    const { t, request } = transport();
    const realStorage = window.localStorage;
    const container = document.createElement('div');
    document.body.appendChild(container);

    const handle = mount(container, t, CONTEXT);
    expect(isAssistMode()).toBe(true);
    expect(getAssistTransport()).toBe(t);
    expect(window.localStorage).not.toBe(realStorage);

    await window.fetch(`${ASSIST_URL_ORIGIN}/ping`);
    expect(request).toHaveBeenCalledTimes(1);

    handle.unmount();
    expect(isAssistMode()).toBe(false);
    expect(window.localStorage).toBe(realStorage);
    expect(window.fetch).toBe(nativeFetch);
    container.remove();
  });
});
