// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { describeDevError, resetDevErrorsForTests } from '../devErrors';
import { protocolMismatch } from '../protocol';
import { SDK_PROTOCOL_VERSION } from '../contract/elements';

afterEach(resetDevErrorsForTests);

describe('describeDevError', () => {
  it('takes the line from the first stack frame, with or without a column', () => {
    const a = new Error('x');
    a.stack = 'Error: x\n    at f (blob:1/widget.mjs:12:5)';
    const b = new Error('x');
    b.stack = 'WorkerError: x\n    at blob:1/widget.mjs:9';
    expect(describeDevError(a).line).toBe(12);
    expect(describeDevError(b).line).toBe(9);
  });

  it('has no line when the stack names none', () => {
    const e = new Error('only text: 12:3');
    e.stack = 'Error: only text: 12:3';
    expect(describeDevError(e)).toEqual({ message: 'only text: 12:3', line: null });
  });
});

describe('protocolMismatch', () => {
  it('is null for an app that declares nothing or the host protocol', () => {
    expect(protocolMismatch(undefined)).toBeNull();
    expect(protocolMismatch(null)).toBeNull();
    expect(protocolMismatch(SDK_PROTOCOL_VERSION)).toBeNull();
  });

  it('reports both numbers when they differ', () => {
    expect(protocolMismatch(SDK_PROTOCOL_VERSION + 1)).toEqual({ declared: SDK_PROTOCOL_VERSION + 1, host: SDK_PROTOCOL_VERSION });
  });
});
