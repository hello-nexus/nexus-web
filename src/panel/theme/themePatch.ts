import type { PanelDevicePatch } from '../../api/panel';
import { encodeSkinBackgroundMode } from '../background/panelBackground';
import type { PanelThemeSettingsState } from '../editor/PanelThemeSettings';

/**
 * Every theme field a panel record stores, written out from a theme state.
 * An undo sends the whole set: a field the original edit never wrote must
 * still go back, and the record clears one only through an explicit value
 * (an empty string for a string, the default for the rest).
 */
export function themePatchFromState(s: PanelThemeSettingsState): PanelDevicePatch {
  const skinned = s.skin != null || s.backgroundMode === 'skin';
  return {
    themeMode: s.themeMode,
    themeSyncWithDesktop: s.themeSyncWithDesktop,
    accentColor: s.accentColor,
    accentSyncWithDesktop: s.accentSyncWithDesktop,
    backgroundColor: s.backgroundColor,
    backgroundColorLight: s.backgroundColorLight,
    backgroundMode: skinned
      ? encodeSkinBackgroundMode(s.backgroundMode, s.backgroundModeBefore, s.backgroundHeld)
      : s.backgroundMode,
    backgroundEffect: s.backgroundEffect,
    backgroundTemplate: s.backgroundTemplate,
    backgroundTemplates: s.backgroundTemplates,
    backgroundOpacity: s.backgroundOpacity,
    backdrop: s.backdrop,
    backgroundMediaId: s.backgroundMediaId ?? '',
    backgroundMediaType: s.backgroundMediaType ?? '',
    backgroundMediaAlpha: s.backgroundMediaAlpha,
    backgroundMediaSlideshow: s.backgroundSlideshow,
    backgroundMediaInterval: s.backgroundSlideshowInterval,
    backgroundMediaShuffle: s.backgroundSlideshowShuffle,
    backgroundMediaFinishVideos: s.backgroundSlideshowFinishVideos,
    backgroundMediaOrder: s.backgroundMediaOrder,
    backgroundFrostLevel: s.backgroundFrost,
    immersiveBackdrop: s.immersiveBackdrop,
    gaugeGradient: s.gaugeGradient,
    widgetOpacity: s.widgetOpacity,
    widgetLabels: s.widgetLabels,
    widgetPadding: s.widgetPadding,
    fitToSpace: s.fitToSpace,
    textColorMode: s.textColorMode,
    textColor: s.textColor,
    font: s.font ?? '',
    skin: s.skin ?? '',
    skinOverrides: s.skinOverrides,
  };
}

export function themeEditsDiffer(a: PanelThemeSettingsState, b: PanelThemeSettingsState): boolean {
  return JSON.stringify(themePatchFromState(a)) !== JSON.stringify(themePatchFromState(b));
}
