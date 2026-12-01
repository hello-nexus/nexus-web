import type { ReactNode } from 'react';
import { Film, Sparkles, ArrowLeftRight } from 'lucide-react';
import { InlineError } from '../../common/InlineError/InlineError';
import { Notice } from '../../common/Notice/Notice';
import { Button } from '../../common/Button/Button';
import { ChipGroup } from '../../common/ChipGroup/ChipGroup';
import { EffectCard } from '../../common/EffectCard/EffectCard';
import { EmptyState } from '../../common/EmptyState/EmptyState';
import { SettingRow, SettingSelect, SettingToggle } from '../../common/SettingRow/SettingRow';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { useTranslation } from '../../../lib/i18n';
import {
  TRYX_SPLIT_MEDIA_WIDTH,
  TRYX_SPLIT_MEDIA_HEIGHT,
  type TryxMediaItem,
  type TryxSplitArea,
  type TryxSplitAreaOverlay,
  type TryxSplitBadgeSize,
  type TryxSplitColor,
  type TryxSplitSensor,
  type TryxSplitSnapshot,
} from '../../../api/tryx';
import { TRYX_OVERLAY_ALIGNS, TRYX_OVERLAY_ALIGN_LABEL_KEYS, tryxFontCssStyle, type TryxOverlayAlign } from './tryxOverlayUtils';
import {
  TRYX_SPLIT_AREAS,
  TRYX_SPLIT_BADGE_SIZES,
  TRYX_SPLIT_BADGE_SIZE_LABEL_KEYS,
  TRYX_SPLIT_AREA_LABEL_KEYS,
  TRYX_SPLIT_COLORS,
  TRYX_SPLIT_COLOR_LABEL_KEYS,
  TRYX_SPLIT_SENSOR_LABEL_KEYS,
  findSplitClip,
  splitAreaMedia,
  splitAreaOverlay,
  splitBadgeSize,
  toggleSplitSensor,
} from './tryxSplitUtils';
import styles from './TryxDevicePage.module.scss';

const SPLIT_ASPECT = TRYX_SPLIT_MEDIA_WIDTH / TRYX_SPLIT_MEDIA_HEIGHT;

// Fallback thumbnail for a clip with no local frame.
const MEDIA_PLACEHOLDER =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 96 48'%3E%3Crect width='96' height='48' fill='%23808890' opacity='0.10'/%3E%3C/svg%3E";

const clipDisplayName = (name: string): string => name.split('.h264_')[0] || name;

/** Scroll target for one area's section, so the preview can jump to it. The highlight
 *  class goes on the section box, and its animationend (bubbling here) ends the flash. */
function SplitAreaAnchor({ area, onHighlightEnd, children }: {
  area: TryxSplitArea;
  onHighlightEnd?: () => void;
  children: ReactNode;
}) {
  return (
    <div
      data-split-area={area}
      onAnimationEnd={e => {
        if ((e.target as HTMLElement).classList.contains(styles.splitAreaHighlight)) onHighlightEnd?.();
      }}
    >
      {children}
    </div>
  );
}

const areaBoxClass = (area: TryxSplitArea, highlight: TryxSplitArea | null | undefined): string =>
  highlight === area ? `${styles.sectionBox} ${styles.splitAreaHighlight}` : styles.sectionBox;

function splitSensorLabel(t: (key: string) => string, id: string, catalog: readonly TryxSplitSensor[]): string {
  const key = TRYX_SPLIT_SENSOR_LABEL_KEYS[id];
  return key ? t(key) : (catalog.find(s => s.id === id)?.label ?? id);
}

/** Per-area System Info, text color, alignment, font and badges. */
export function TryxSplitDisplay({ split, highlight, onHighlightEnd, onOverlayChange }: {
  split: TryxSplitSnapshot;
  highlight?: TryxSplitArea | null;
  onHighlightEnd?: () => void;
  onOverlayChange: (area: TryxSplitArea, overlay: TryxSplitAreaOverlay) => void;
}) {
  const { t } = useTranslation();
  const catalogIds = split.sensors.map(s => s.id);
  const fontOptions = split.fonts.map(font => ({ value: font.id, label: font.label }));
  return (
    <>
      {TRYX_SPLIT_AREAS.map(area => {
        const overlay = splitAreaOverlay(split, area);
        const atLimit = overlay.sensors.length >= split.maxSensors;
        const change = (patch: Partial<TryxSplitAreaOverlay>) => onOverlayChange(area, { ...overlay, ...patch });
        return (
          <SplitAreaAnchor key={area} area={area} onHighlightEnd={onHighlightEnd}>
          <SettingsSection title={t(TRYX_SPLIT_AREA_LABEL_KEYS[area])} boxClassName={areaBoxClass(area, highlight)}>
            <SettingRow
              label={t('devices.tryx.splitSystemInfo')}
              description={t('devices.tryx.splitSystemInfoHint', { max: split.maxSensors })}
              align="start"
              wrapControl
            >
              <ChipGroup
                multiSelect
                wrap
                ariaLabel={t('devices.tryx.splitSystemInfo')}
                activeKeys={new Set(overlay.sensors)}
                onToggleKey={id => change({ sensors: toggleSplitSensor(overlay.sensors, id, catalogIds, split.maxSensors) })}
                options={split.sensors.map(s => ({
                  key: s.id,
                  label: splitSensorLabel(t, s.id, split.sensors),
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
            {overlay.badgeSize !== undefined && (overlay.cpuBadge || overlay.gpuBadge) && (
              <SettingRow label={t('devices.tryx.splitBadgeSize')}>
                <ChipGroup
                  ariaLabel={t('devices.tryx.splitBadgeSize')}
                  activeKey={splitBadgeSize(overlay)}
                  onChange={badgeSize => change({ badgeSize: badgeSize as TryxSplitBadgeSize })}
                  options={TRYX_SPLIT_BADGE_SIZES.map(s => ({ key: s, label: t(TRYX_SPLIT_BADGE_SIZE_LABEL_KEYS[s]) }))}
                />
              </SettingRow>
            )}
          </SettingsSection>
          </SplitAreaAnchor>
        );
      })}
    </>
  );
}

/** Per-area clip galleries with upload, Klipy and the swap action. */
export function TryxSplitMedia({ split, highlight, onHighlightEnd, media, uploading, uploadFailed, onPick, onSwap, onUpload, onKlipy, onDelete }: {
  split: TryxSplitSnapshot;
  highlight?: TryxSplitArea | null;
  onHighlightEnd?: () => void;
  media: TryxMediaItem[];
  uploading: boolean;
  uploadFailed: boolean;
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
          <SplitAreaAnchor key={area} area={area} onHighlightEnd={onHighlightEnd}>
          <SettingsSection title={t(TRYX_SPLIT_AREA_LABEL_KEYS[area])} boxClassName={areaBoxClass(area, highlight)}>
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
              {uploadFailed && <InlineError>{t('devices.tryx.uploadFailed')}</InlineError>}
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
          </SplitAreaAnchor>
        );
      })}
    </>
  );
}

/** Two square halves of the panel, each with its clip frame and system-info labels. */
export function TryxSplitPreview({ split, media, fullThumb, onSelectArea }: {
  split: TryxSplitSnapshot;
  onSelectArea: (area: TryxSplitArea) => void;
  media: TryxMediaItem[];
  fullThumb: string | null;
}) {
  const { t } = useTranslation();
  const waiting = !!split.waitingForClips;
  return (
    <>
    <div
      className={styles.splitPreview}
      style={waiting && fullThumb ? { backgroundImage: `url(${fullThumb})`, backgroundSize: 'cover', backgroundPosition: 'center' } : undefined}
    >
      {TRYX_SPLIT_AREAS.map(area => {
        const overlay = splitAreaOverlay(split, area);
        const thumb = findSplitClip(media, splitAreaMedia(split, area))?.thumb;
        return (
          <button
            key={area}
            type="button"
            className={styles.splitPreviewArea}
            aria-label={t('devices.tryx.splitPreviewAreaAria', { area: t(TRYX_SPLIT_AREA_LABEL_KEYS[area]) })}
            onClick={() => onSelectArea(area)}
            style={thumb && !waiting ? { backgroundImage: `url(${thumb})` } : undefined}
          >
            {!waiting && <span
              className={styles.splitPreviewText}
              style={{
                ...tryxFontCssStyle(overlay.font),
                textAlign: overlay.align,
                color: overlay.color === 'black' ? '#000000' : '#ffffff',
              }}
            >
              {overlay.sensors.map(id => (
                <span key={id}>{splitSensorLabel(t, id, split.sensors)}</span>
              ))}
            </span>}
          </button>
        );
      })}
    </div>
    {waiting && <Notice tone="warning" role="status">{t('devices.tryx.splitWaitingForClips')}</Notice>}
    </>
  );
}
