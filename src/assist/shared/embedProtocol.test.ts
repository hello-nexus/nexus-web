import { describe, expect, it } from 'vitest';
import {
  formatCustomerCode,
  isTrustedMessage,
  parseClaimGranted,
  parseClaimRequest,
  parseFrameHeight,
  parseFrameState,
  resolveConsoleOrigin,
  resolveRepOrigin,
  splitCustomerCode,
} from './embedProtocol';

const good = {
  type: 'nexus-assist/claim-request',
  locator4: '4821',
  consoleKeySpkiDer: 'A'.repeat(122),
};

describe('embedProtocol', () => {
  it('accepts exactly the claim request shape and nothing else', () => {
    expect(parseClaimRequest(good)).toEqual(good);
    expect(parseClaimRequest({ ...good, secret6: '907315' })).toBeNull();
    expect(parseClaimRequest({ ...good, locator4: '482' })).toBeNull();
    expect(parseClaimRequest({ ...good, consoleKeySpkiDer: 'A'.repeat(121) })).toBeNull();
    expect(parseClaimRequest({ ...good, consoleKeySpkiDer: `${'A'.repeat(121)}=` })).toBeNull();
    expect(parseClaimRequest({ ...good, type: 'other' })).toBeNull();
    expect(parseClaimRequest(null)).toBeNull();
    expect(parseClaimRequest('x')).toBeNull();
  });

  it('accepts exactly the claim grant shape and nothing else', () => {
    const message = { type: 'nexus-assist/claim-granted', grant: { session_id: 's' } };
    expect(parseClaimGranted(message)).toEqual({ grant: { session_id: 's' } });
    expect(parseClaimGranted({ ...message, token: 'x' })).toBeNull();
    expect(parseClaimGranted({ ...message, grant: null })).toBeNull();
    expect(parseClaimGranted({ ...message, grant: [] })).toBeNull();
    expect(parseClaimGranted({ ...message, type: 'other' })).toBeNull();
    expect(parseClaimGranted(null)).toBeNull();
  });

  it('parses frame state messages strictly', () => {
    expect(parseFrameState({ type: 'nexus-assist/frame-state', state: 'active' })).toBe('active');
    expect(parseFrameState({ type: 'nexus-assist/frame-state', state: 'idle' })).toBe('idle');
    expect(parseFrameState({ type: 'nexus-assist/frame-state', state: 'busy' })).toBe('busy');
    expect(parseFrameState({ type: 'nexus-assist/frame-state', state: 'x' })).toBeNull();
    expect(parseFrameState({ type: 'nexus-assist/frame-state', state: 'idle', extra: 1 })).toBeNull();
  });

  it('takes a frame height only as a whole number within bounds', () => {
    const message = { type: 'nexus-assist/frame-height', height: 143 };
    expect(parseFrameHeight(message)).toBe(143);
    for (const height of [0, -1, 2001, 12.5, NaN, Infinity, '143', null]) {
      expect(parseFrameHeight({ ...message, height })).toBeNull();
    }
    expect(parseFrameHeight({ ...message, extra: 1 })).toBeNull();
    expect(parseFrameHeight({ ...message, type: 'nexus-assist/frame-state' })).toBeNull();
    expect(parseFrameHeight(null)).toBeNull();
  });

  it('trusts a message only for the exact origin and exact source window', () => {
    const win = {};
    expect(isTrustedMessage({ origin: 'https://c.example', source: win }, 'https://c.example', win)).toBe(true);
    expect(isTrustedMessage({ origin: 'https://c.example', source: {} }, 'https://c.example', win)).toBe(false);
    expect(isTrustedMessage({ origin: 'https://x.example', source: win }, 'https://c.example', win)).toBe(false);
    expect(isTrustedMessage({ origin: 'https://c.example', source: null }, 'https://c.example', null)).toBe(false);
    expect(isTrustedMessage({ origin: '', source: win }, '', win)).toBe(false);
  });

  it('splits the customer code with or without separators and rejects anything else', () => {
    expect(splitCustomerCode('4821 907 315')).toEqual({ locator4: '4821', secret6: '907315' });
    expect(splitCustomerCode('4821907315')).toEqual({ locator4: '4821', secret6: '907315' });
    expect(splitCustomerCode(' 4821-907-315 ')).toEqual({ locator4: '4821', secret6: '907315' });
    expect(splitCustomerCode('4821 907 31')).toBeNull();
    expect(splitCustomerCode('4821 907 3155')).toBeNull();
    expect(splitCustomerCode('48a1 907 315')).toBeNull();
    expect(formatCustomerCode('4821907315')).toBe('4821 907 315');
    expect(formatCustomerCode('48')).toBe('48');
  });

  it('derives frame origins from the host and honors explicit overrides', () => {
    const rep = { protocol: 'https:', host: 'assist.hellonexus.com' };
    const con = { protocol: 'https:', host: 'assist-console.hellonexus.com' };
    expect(resolveConsoleOrigin(rep)).toBe('https://assist-console.hellonexus.com');
    expect(resolveRepOrigin(con)).toBe('https://assist.hellonexus.com');
    expect(resolveConsoleOrigin({ protocol: 'https:', host: 'assist.test:18445' }, 'https://assist-console.test:18446')).toBe(
      'https://assist-console.test:18446',
    );
    expect(resolveRepOrigin({ protocol: 'https:', host: 'assist-console.test:18446' }, 'https://assist.test:18445')).toBe(
      'https://assist.test:18445',
    );
    // Plain http is trusted only on an explicit localhost host; other hosts never yield an origin.
    expect(resolveConsoleOrigin({ protocol: 'http:', host: 'assist.localhost:3000' })).toBe('http://assist-console.localhost:3000');
    expect(resolveConsoleOrigin({ protocol: 'http:', host: 'assist.example.com' })).toBe('');
    expect(resolveConsoleOrigin({ protocol: 'https:', host: 'example.com' })).toBe('');
    expect(resolveRepOrigin({ protocol: 'https:', host: 'example.com' })).toBe('');
    expect(resolveConsoleOrigin(rep, 'https://user:pw@evil.example')).toBe('https://assist-console.hellonexus.com');
  });
});
