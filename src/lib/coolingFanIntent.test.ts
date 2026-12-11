import { describe, expect, it, vi } from 'vitest';
import { onCoolingFanRequested, requestCoolingFan, takeCoolingFan } from './coolingFanIntent';

describe('coolingFanIntent', () => {
  it('hands a request over once', () => {
    requestCoolingFan('lianli-flex:AA11:port0');
    expect(takeCoolingFan()).toBe('lianli-flex:AA11:port0');
    expect(takeCoolingFan()).toBeNull();
  });

  it('keeps only the latest request', () => {
    requestCoolingFan('a');
    requestCoolingFan('b');
    expect(takeCoolingFan()).toBe('b');
  });

  it('expires a request nobody took', () => {
    requestCoolingFan('a', 1_000);
    expect(takeCoolingFan(1_000 + 11_000)).toBeNull();
  });

  it('signals an open page when a fan is requested', () => {
    const handler = vi.fn();
    const off = onCoolingFanRequested(handler);
    requestCoolingFan('a');
    expect(handler).toHaveBeenCalledTimes(1);
    expect(takeCoolingFan()).toBe('a');
    off();
  });
});
