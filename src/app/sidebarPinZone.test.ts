// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { pinZoneBottom } from './sidebarPinZone';

const TAIL = { top: 100, bottom: 700 };

describe('pinZoneBottom', () => {
  it('ends at the last pinned row, above the More row and DEVICES', () => {
    const rows = [{ bottom: 150 }, { bottom: 190 }, { bottom: 230 }];
    expect(pinZoneBottom(rows, TAIL)).toBe(230);
  });

  it('never extends past the scroll area', () => {
    expect(pinZoneBottom([{ bottom: 900 }], TAIL)).toBe(700);
  });

  it('collapses to the top of the scroll area with no pinned rows', () => {
    expect(pinZoneBottom([], TAIL)).toBe(100);
  });
});
