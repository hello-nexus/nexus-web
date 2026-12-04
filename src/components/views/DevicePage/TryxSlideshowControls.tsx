import { SettingSelect, SettingToggle } from '../../common/SettingRow/SettingRow';
import { useTranslation } from '../../../lib/i18n';
import { SLIDESHOW_INTERVALS, normalizeSlideshowInterval, slideshowIntervalLabel } from '../../../panel/slideshow/slideshow';
import { DEFAULT_TRYX_SLIDESHOW, type TryxSlideshow } from '../../../api/tryx';

/** Slideshow toggle plus interval, shuffle and finish-videos rows, shared by full screen and each split area. */
export function TryxSlideshowControls({ slideshow, paused, hint, pausedHint, onChange }: {
  slideshow: TryxSlideshow;
  paused: boolean;
  /** Overrides the default hint, for a gallery that holds more than videos. */
  hint?: string;
  /** Shown instead of the usual hint while the slideshow is paused. */
  pausedHint: string;
  onChange: (patch: Partial<TryxSlideshow>) => void;
}) {
  const { t, language } = useTranslation();
  return (
    <>
      <SettingToggle
        label={t('devices.tryx.slideshow')}
        description={paused ? pausedHint : (hint ?? t('devices.tryx.slideshowHint'))}
        disabled={paused}
        checked={slideshow.enabled}
        onChange={enabled => onChange({ enabled })}
      />
      {slideshow.enabled && (
        <SettingSelect
          label={t('slideshow.interval')}
          value={String(normalizeSlideshowInterval(slideshow.intervalSec, DEFAULT_TRYX_SLIDESHOW.intervalSec))}
          options={SLIDESHOW_INTERVALS.map(seconds => ({
            value: String(seconds),
            label: slideshowIntervalLabel(t, language, seconds),
          }))}
          disabled={paused}
          onChange={value => onChange({ intervalSec: Number(value) })}
        />
      )}
      {slideshow.enabled && (
        <SettingToggle
          label={t('slideshow.shuffle')}
          checked={slideshow.shuffle}
          disabled={paused}
          onChange={shuffle => onChange({ shuffle })}
        />
      )}
      {slideshow.enabled && (
        <SettingToggle
          label={t('slideshow.finishVideos')}
          description={t('slideshow.finishVideosHint')}
          checked={slideshow.finishVideos}
          disabled={paused}
          onChange={finishVideos => onChange({ finishVideos })}
        />
      )}
    </>
  );
}
