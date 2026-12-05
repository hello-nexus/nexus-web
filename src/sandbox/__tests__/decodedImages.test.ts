import { beforeEach, describe, it, expect } from 'vitest';
import { DECODED_LIMITS, clearDecoded, isRemembered, rememberDecoded, touchDecoded } from '../ui/decodedImages';

const img = (w = 0, h = 0) => ({ naturalWidth: w, naturalHeight: h }) as HTMLImageElement;

beforeEach(() => clearDecoded());

describe('decoded image memory', () => {
  it('remembers blob and https sources only', () => {
    rememberDecoded('blob:https://nexus.local/1', img());
    rememberDecoded('https://cdn.example/a.png', img());
    rememberDecoded('data:image/png;base64,AAAA', img());
    expect(isRemembered('blob:https://nexus.local/1')).toBe(true);
    expect(isRemembered('https://cdn.example/a.png')).toBe(true);
    expect(isRemembered('data:image/png;base64,AAAA')).toBe(false);
  });

  it('holds a full tank plus a prism and radiant species worth of sheets', () => {
    for (let i = 0; i < 110; i++) rememberDecoded(`blob:https://nexus.local/sheet-${i}`, img(300, 300));
    for (let i = 0; i < 110; i++) expect(isRemembered(`blob:https://nexus.local/sheet-${i}`)).toBe(true);
  });

  it('bounds the decoded bytes, dropping the oldest first', () => {
    const side = Math.floor(Math.sqrt(DECODED_LIMITS.MAX_DECODED_BYTES / 4 / 4));
    for (let i = 0; i < 6; i++) rememberDecoded(`blob:https://nexus.local/big-${i}`, img(side, side));
    expect(isRemembered('blob:https://nexus.local/big-0')).toBe(false);
    expect(isRemembered('blob:https://nexus.local/big-1')).toBe(false);
    expect(isRemembered('blob:https://nexus.local/big-5')).toBe(true);
  });

  it('bounds the entry count', () => {
    for (let i = 0; i < DECODED_LIMITS.MAX_ENTRIES + 10; i++) rememberDecoded(`blob:https://nexus.local/n-${i}`, img());
    expect(isRemembered('blob:https://nexus.local/n-0')).toBe(false);
    expect(isRemembered(`blob:https://nexus.local/n-${DECODED_LIMITS.MAX_ENTRIES + 9}`)).toBe(true);
  });

  it('keeps a touched entry past newer ones', () => {
    const n = DECODED_LIMITS.MAX_ENTRIES;
    for (let i = 0; i < n; i++) rememberDecoded(`blob:https://nexus.local/t-${i}`, img());
    touchDecoded('blob:https://nexus.local/t-0');
    rememberDecoded('blob:https://nexus.local/t-new', img());
    expect(isRemembered('blob:https://nexus.local/t-0')).toBe(true);
    expect(isRemembered('blob:https://nexus.local/t-1')).toBe(false);
  });
});
