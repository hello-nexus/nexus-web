// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { effectChainModes, presetDeviceIds, presetTarget } from './firmwareChains';

describe('presetDeviceIds', () => {
  it('lists chains not in custom mode, including per zone, under the family prefix', () => {
    const chains = [{ mac: 'A', mode: 'custom' }, { mac: 'B', mode: 'perZone' }, { mac: 'C', mode: 'rainbow' }];
    expect(presetDeviceIds('lianli-flex:', chains)).toEqual(['lianli-flex:B', 'lianli-flex:C']);
  });
});

describe('presetTarget', () => {
  it('splits a device id into family and MAC', () => {
    expect(presetTarget('lianli-flex:AA11')).toEqual({ family: 'flex', mac: 'AA11' });
    expect(presetTarget('lianli-wireless:BB22')).toEqual({ family: 'wireless', mac: 'BB22' });
    expect(presetTarget('lianli:port0')).toBeNull();
  });
});

describe('effectChainModes', () => {
  it('keeps the chains with a catalog and the mode each plays, leaving out the ones without', () => {
    const modes = [{ key: 'rainbow' }];
    const chains = [
      { mac: 'A', mode: 'custom', modes },
      { mac: 'B', mode: 'rainbow', modes },
      { mac: 'C', mode: 'custom', modes: [] },
      { mac: 'D', mode: 'perLane', modes },
    ];
    expect([...effectChainModes('lianli-wireless:', chains)]).toEqual([
      ['lianli-wireless:A', 'custom'],
      ['lianli-wireless:B', 'rainbow'],
      ['lianli-wireless:D', 'perLane'],
    ]);
  });

  it('reports a mode the catalog does not list as unknown, keeping the chain', () => {
    const chains = [{ mac: 'A', mode: 'removedEffect', modes: [{ key: 'rainbow' }] }];
    expect([...effectChainModes('lianli-wireless:', chains)]).toEqual([['lianli-wireless:A', null]]);
  });
});
