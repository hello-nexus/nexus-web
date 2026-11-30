import { describe, expect, it } from 'vitest';
import type { PanelDeviceRecord } from '../../api/panel';
import { buildPanelTheme } from './panelTheme';
import { themeEditsDiffer, themePatchFromState } from './themePatch';
import { pickSkin } from './skinBackgroundSwitch';

const asRecord = (patch: object) => ({
  id: 'd',
  capabilities: { surface: 'y70', family: 'y70' },
  ...patch,
}) as unknown as PanelDeviceRecord;

describe('themePatchFromState', () => {
  it('round-trips a default theme through a record', () => {
    const base = buildPanelTheme(null, null);
    const back = buildPanelTheme(null, asRecord(themePatchFromState(base)));
    expect(themePatchFromState(back)).toEqual(themePatchFromState(base));
  });

  it('round-trips a customised theme', () => {
    const base = buildPanelTheme(null, null);
    const custom = {
      ...base,
      accentColor: '#112233',
      accentSyncWithDesktop: false,
      backgroundColor: '#010203',
      backgroundColorLight: '#f0f0f0',
      backgroundOpacity: 0.4,
      backgroundFrost: 30,
      widgetOpacity: 0.6,
      widgetLabels: false,
      widgetPadding: 50,
      textColor: '#ffffff',
      backgroundSlideshow: true,
      backgroundSlideshowInterval: 30,
      backgroundMediaId: 'm1',
      backgroundMediaType: 'static' as const,
    };
    const back = buildPanelTheme(null, asRecord(themePatchFromState(custom)));
    expect(themePatchFromState(back)).toEqual(themePatchFromState(custom));
  });

  it('keeps the pre-skin hold in the stored background mode', () => {
    const base = buildPanelTheme(null, null);
    const change = pickSkin(base, 'pixel');
    const skinned = { ...base, ...change.theme };
    const patch = themePatchFromState(skinned);
    expect(patch.backgroundMode).toBe(change.patch.backgroundMode);
    const back = buildPanelTheme(null, asRecord(patch));
    expect(themePatchFromState(back).backgroundMode).toBe(patch.backgroundMode);
    expect(back.backgroundModeBefore).toBe(skinned.backgroundModeBefore);
  });

  it('clears an unset media reference with an empty string', () => {
    const base = buildPanelTheme(null, null);
    const patch = themePatchFromState(base);
    expect(patch.backgroundMediaId).toBe('');
    expect(patch.backgroundMediaType).toBe('');
    expect(patch.skin).toBe('');
    expect(patch.font).toBe('');
  });
});

describe('themeEditsDiffer', () => {
  it('compares what would be written', () => {
    const base = buildPanelTheme(null, null);
    expect(themeEditsDiffer(base, { ...base })).toBe(false);
    expect(themeEditsDiffer(base, { ...base, backgroundColor: '#000001' })).toBe(true);
  });
});
