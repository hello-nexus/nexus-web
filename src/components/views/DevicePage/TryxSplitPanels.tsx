import { Film, Sparkles, ArrowLeftRight } from 'lucide-react';
import { Button } from '../../common/Button/Button';
import { ChipGroup } from '../../common/ChipGroup/ChipGroup';
import { EffectCard } from '../../common/EffectCard/EffectCard';
import { EmptyState } from '../../common/EmptyState/EmptyState';
import { SettingRow, SettingSelect, SettingToggle } from '../../common/SettingRow/SettingRow';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { useTranslation } from '../../../lib/i18n';
import type { TryxMediaItem, TryxSplitArea, TryxSplitAreaOverlay, TryxSplitColor, TryxSplitSnapshot } from '../../../api/tryx';
import { TRYX_OVERLAY_ALIGNS, TRYX_OVERLAY_ALIGN_LABEL_KEYS, tryxFontCssStyle, type TryxOverlayAlign } from './tryxOverlayUtils';
import {
  TRYX_SPLIT_AREAS,
  TRYX_SPLIT_AREA_LABEL_KEYS,
  TRYX_SPLIT_COLORS,
  TRYX_SPLIT_COLOR_LABEL_KEYS,
  TRYX_SPLIT_SENSOR_LABEL_KEYS,
  findSplitClip,
  humanizeFontId,
  splitAreaMedia,
  splitAreaOverlay,
  splitFontLabelKey,
  toggleSplitSensor,
} from './tryxSplitUtils';
import styles from './TryxDevicePage.module.scss';

const SPLIT_ASPECT = 1120 / 1080;

// Fallback thumbnail for a clip with no local frame.
const MEDIA_PLACEHOLDER =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 96 48'%3E%3Crect width='96' height='48' fill='%23808890' opacity='0.10'/%3E%3C/svg%3E";

const clipDisplayName = (name: string): string => name.split('.h264_')[0] || name;

/** Per-area System Info, text color, alignment, font and badges. */
export function TryxSplitDisplay({ split, onOverlayChange }: {
  split: TryxSplitSnapshot;
  onOverlayChange: (area: TryxSplitArea, overlay: TryxSplitAreaOverlay) => void;
}) {
  const { t } = useTranslation();
  const catalogIds = split.sensors.map(s => s.id);
  const fontOptions = split.fonts.map(font => {
    const key = splitFontLabelKey(font);
    return { value: font, label: key ? t(key) : humanizeFontId(font) };
  });
  return (
    <>
      {TRYX_SPLIT_AREAS.map(area => {
        const overlay = splitAreaOverlay(split, area);
        const atLimit = overlay.sensors.length >= split.maxSensors;
        const change = (patch: Partial<TryxSplitAreaOverlay>) => onOverlayChange(area, { ...overlay, ...patch });
        return (
          <SettingsSection key={area} title={t(TRYX_SPLIT_AREA_LABEL_KEYS[area])} boxClassName={styles.sectionBox}>
            <SettingRow
              label={t('devices.tryx.splitSystemInfo')}
              description={t('devices.tryx.splitSystemInfoHint', { max: split.maxSensors })}
              align="start"
            >
              <ChipGroup
                multiSelect
                wrap
                ariaLabel={t('devices.tryx.splitSystemInfo')}
                activeKeys={new Set(overlay.sensors)}
                onToggleKey={id => change({ sensors: toggleSplitSensor(overlay.sensors, id, catalogIds, split.maxSensors) })}
                options={split.sensors.map(s => ({
                  key: s.id,
                  label: t(TRYX_SPLIT_SENSOR_LABEL_KEYS[s.id] ?? 'devices.tryx.splitSystemInfo'),
                  disabled: atLimit && !overlay.sensors.includes(s.id),
                }))}
              />
            </SettingRow>
            <SettingRow label={t('devices.tryx.color')}>
              <ChipGroup
                ariaLabel={t('devices.tryx.color')}
                activeKey={overlay.color}
                onChange={color => change({ color: color as TryxSplitColor })}
                options={TRYX_SPLIT_COLORS.map(c => ({ key: c, label: t(TRYX_SPLIT_COLOR_LABEL_KEYS[c]) }))}
              />
            </SettingRow>
            <SettingRow label={t('devices.tryx.align')}>
              <ChipGroup
                ariaLabel={t('devices.tryx.align')}
                activeKey={overlay.align}
                onChange={align => change({ align: align as TryxOverlayAlign })}
                options={TRYX_OVERLAY_ALIGNS.map(a => ({ key: a, label: t(TRYX_OVERLAY_ALIGN_LABEL_KEYS[a]) }))}
              />
            </SettingRow>
            <SettingSelect
              label={t('devices.tryx.font')}
              value={overlay.font}
              options={fontOptions}
              onChange={font => change({ font })}
            />
            <SettingToggle
              label={t('devices.tryx.splitCpuBadge')}
              checked={overlay.cpuBadge}
              onChange={cpuBadge => change({ cpuBadge })}
            />
            <SettingToggle
              label={t('devices.tryx.splitGpuBadge')}
              checked={overlay.gpuBadge}
              onChange={gpuBadge => change({ gpuBadge })}
            />
          </SettingsSection>
        );
      })}
    </>
  );
}

/** Per-area clip galleries with upload, Klipy and the swap action. */
export function TryxSplitMedia({ split, media, uploading, onPick, onSwap, onUpload, onKlipy, onDelete }: {
  split: TryxSplitSnapshot;
  media: TryxMediaItem[];
  uploading: boolean;
  onPick: (area: TryxSplitArea, name: string) => void;
  onSwap: () => void;
  onUpload: (area: TryxSplitArea) => void;
  onKlipy: (area: TryxSplitArea) => void;
  onDelete: (name: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      {TRYX_SPLIT_AREAS.map(area => {
        const current = splitAreaMedia(split, area);
        return (
          <SettingsSection key={area} title={t(TRYX_SPLIT_AREA_LABEL_KEYS[area])} boxClassName={styles.sectionBox}>
            <div className={styles.libraryBlock}>
              <div className={styles.libraryHeaderRow}>
                <div className={styles.libraryActions}>
                  <Button size="sm" tone="neutral" disabled={uploading} onClick={() => onUpload(area)}>
                    {uploading ? t('devices.tryx.uploading') : t('devices.tryx.uploadMedia')}
                  </Button>
                  <Button
                    size="sm"
                    tone="neutral"
                    icon={<Sparkles size={16} aria-hidden />}
                    disabled={uploading}
                    onClick={() => onKlipy(area)}
                  >
                    {t('lighting.controls.klipyBrowse')}
                  </Button>
                  {area === 'left' && (
                    <Button
                      size="sm"
                      tone="neutral"
                      icon={<ArrowLeftRight size={16} aria-hidden />}
                      disabled={uploading}
                      onClick={onSwap}
                    >
                      {t('devices.tryx.splitSwap')}
                    </Button>
                  )}
                </div>
              </div>
              {media.length > 0 ? (
                <div className={styles.mediaGrid}>
                  {media.map(item => (
                    <EffectCard
                      key={`${area}-${item.name}`}
                      asDiv
                      label={item.label ?? clipDisplayName(item.name)}
                      thumbUrl={item.thumb ?? MEDIA_PLACEHOLDER}
                      thumbStatic
                      thumbAspect={SPLIT_ASPECT}
                      active={item.name === current}
                      onClick={() => onPick(area, item.name)}
                      onDelete={() => onDelete(item.name)}
                      deleteAriaLabel={t('devices.tryx.deleteMediaAria')}
                    />
                  ))}
                </div>
              ) : (
                <EmptyState
                  icon={<Film size={28} />}
                  title={t('devices.tryx.noMedia')}
                  hint={t('devices.tryx.splitNoMediaHint')}
                  compact
                />
              )}
            </div>
          </SettingsSection>
        );
      })}
    </>
  );
}

/** Two square halves of the panel, each with its clip frame and system-info labels. */
export function TryxSplitPreview({ split, media }: { split: TryxSplitSnapshot; media: TryxMediaItem[] }) {
  const { t } = useTranslation();
  return (
    <div className={styles.splitPreview}>
      {TRYX_SPLIT_AREAS.map(area => {
        const overlay = splitAreaOverlay(split, area);
        const thumb = findSplitClip(media, splitAreaMedia(split, area))?.thumb;
        return (
          <div
            key={area}
            className={styles.splitPreviewArea}
            style={thumb ? { backgroundImage: `url(${thumb})` } : undefined}
          >
            <div
              className={styles.splitPreviewText}
              style={{
                ...tryxFontCssStyle(overlay.font),
                textAlign: overlay.align,
                color: overlay.color === 'black' ? '#000000' : '#ffffff',
              }}
            >
              {overlay.sensors.map(id => (
                <span key={id}>{t(TRYX_SPLIT_SENSOR_LABEL_KEYS[id] ?? 'devices.tryx.splitSystemInfo')}</span>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
