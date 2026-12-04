import { useRef, type CSSProperties, type RefObject } from 'react';
import { Film, Sparkles, ArrowLeftRight } from 'lucide-react';
import { InlineError } from '../../common/InlineError/InlineError';
import { Notice } from '../../common/Notice/Notice';
import { Button } from '../../common/Button/Button';
import { ChipGroup } from '../../common/ChipGroup/ChipGroup';
import { EffectCard } from '../../common/EffectCard/EffectCard';
import { EmptyState } from '../../common/EmptyState/EmptyState';
import { SettingRow, SettingToggle } from '../../common/SettingRow/SettingRow';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { useTranslation } from '../../../lib/i18n';
import {
  TRYX_SPLIT_MEDIA_WIDTH,
  TRYX_SPLIT_MEDIA_HEIGHT,
  type TryxMediaItem,
  type TryxSplitArea,
  type TryxSplitAreaOverlay,
  type TryxSlideshow,
  type TryxSplitBadgeSize,
  type TryxSplitSnapshot,
} from '../../../api/tryx';
import type { TryxClockPreviewContext, TryxOverlayValue, TryxSensorsByGroup } from './tryxOverlayUtils';
import {
  TRYX_SPLIT_AREAS,
  TRYX_SPLIT_BADGE_SIZES,
  TRYX_SPLIT_BADGE_SIZE_LABEL_KEYS,
  TRYX_SPLIT_AREA_LABEL_KEYS,
  findSplitClip,
  splitAreaMedia,
  splitAreaOverlay,
  splitBadgeSize,
  splitClipLabel,
  splitMediaForArea,
} from './tryxSplitUtils';
import { TryxOverlayEditor } from './TryxOverlayEditor';
import { TryxOverlayStats } from './TryxOverlayStats';
import { TryxSlideshowControls } from './TryxSlideshowControls';
import styles from './TryxDevicePage.module.scss';

const SPLIT_ASPECT = TRYX_SPLIT_MEDIA_WIDTH / TRYX_SPLIT_MEDIA_HEIGHT;

// Fallback thumbnail for a clip with no local frame.
const MEDIA_PLACEHOLDER =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 96 48'%3E%3Crect width='96' height='48' fill='%23808890' opacity='0.10'/%3E%3C/svg%3E";

/** Left | Right switch, the one accessible control for the area choice; Swap sits beside it where it is passed. */
function TryxSplitAreaSwitch({ area, onAreaChange, onSwap, swapDisabled }: {
  area: TryxSplitArea;
  onAreaChange: (area: TryxSplitArea) => void;
  onSwap?: () => void;
  swapDisabled?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <SettingsSection boxClassName={styles.sectionBox}>
      <SettingRow label={t('devices.tryx.splitAreaPicker')}>
        <ChipGroup
          ariaLabel={t('devices.tryx.splitAreaPicker')}
          activeKey={area}
          onChange={key => onAreaChange(key as TryxSplitArea)}
          options={TRYX_SPLIT_AREAS.map(a => ({ key: a, label: t(TRYX_SPLIT_AREA_LABEL_KEYS[a]) }))}
        />
      </SettingRow>
      {onSwap && (
        <SettingRow label={t('devices.tryx.splitSwap')}>
          <Button
            size="sm"
            tone="neutral"
            icon={<ArrowLeftRight size={16} aria-hidden />}
            aria-label={t('devices.tryx.splitSwap')}
            disabled={swapDisabled}
            onClick={onSwap}
          />
        </SettingRow>
      )}
    </SettingsSection>
  );
}

/** Display tab in split mode: the area switch, then the selected area's overlay editor (the full-screen one) and badges. */
export function TryxSplitDisplay({ split, area, onAreaChange, value, sensorsByGroup, onValueChange, onOverlayChange }: {
  split: TryxSplitSnapshot;
  area: TryxSplitArea;
  onAreaChange: (area: TryxSplitArea) => void;
  /** The area's editable overlay; null when the service sends none, which hides the editor. */
  value: TryxOverlayValue | null;
  sensorsByGroup: TryxSensorsByGroup;
  onValueChange: (area: TryxSplitArea, value: TryxOverlayValue) => void;
  onOverlayChange: (area: TryxSplitArea, overlay: TryxSplitAreaOverlay) => void;
}) {
  const { t } = useTranslation();
  const overlay = splitAreaOverlay(split, area);
  const change = (patch: Partial<TryxSplitAreaOverlay>) => onOverlayChange(area, { ...overlay, ...patch });
  return (
    <>
      <TryxSplitAreaSwitch area={area} onAreaChange={onAreaChange} />
      <SettingsSection title={t(TRYX_SPLIT_AREA_LABEL_KEYS[area])} boxClassName={styles.sectionBox}>
        {value && (
          <TryxOverlayEditor value={value} onChange={next => onValueChange(area, next)} sensorsByGroup={sensorsByGroup} />
        )}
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
    </>
  );
}

/** Media tab in split mode: the area switch with Swap, then the selected area's gallery and slideshow. */
export function TryxSplitMedia({ split, area, onAreaChange, media, uploading, uploadFailed, pausedAreas, onSwap, onSlideshowChange, onPick, onUpload, onKlipy, onDelete }: {
  split: TryxSplitSnapshot;
  area: TryxSplitArea;
  onAreaChange: (area: TryxSplitArea) => void;
  media: TryxMediaItem[];
  uploading: boolean;
  uploadFailed: boolean;
  pausedAreas: Partial<Record<TryxSplitArea, boolean>>;
  onSwap: () => void;
  onSlideshowChange: (area: TryxSplitArea, patch: Partial<TryxSlideshow>) => void;
  onPick: (area: TryxSplitArea, name: string) => void;
  onUpload: (area: TryxSplitArea) => void;
  onKlipy: (area: TryxSplitArea) => void;
  onDelete: (name: string) => void;
}) {
  const { t } = useTranslation();
  const overlay = splitAreaOverlay(split, area);
  const current = splitAreaMedia(split, area);
  const areaMedia = splitMediaForArea(media, area);
  return (
    <>
      <TryxSplitAreaSwitch area={area} onAreaChange={onAreaChange} onSwap={onSwap} swapDisabled={uploading} />
      <SettingsSection title={t(TRYX_SPLIT_AREA_LABEL_KEYS[area])} boxClassName={styles.sectionBox}>
        {overlay.slideshow && (
          <TryxSlideshowControls
            slideshow={overlay.slideshow}
            paused={!!pausedAreas[area]}
            hint={t('devices.tryx.splitSlideshowHint')}
            pausedHint={t('devices.tryx.splitSlideshowPausedHint')}
            onChange={patch => onSlideshowChange(area, patch)}
          />
        )}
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
            </div>
          </div>
          {uploadFailed && <InlineError>{t('devices.tryx.uploadFailed')}</InlineError>}
          {areaMedia.length > 0 ? (
            <div className={styles.mediaGrid}>
              {areaMedia.map(item => (
                <EffectCard
                  key={`${area}-${item.name}`}
                  asDiv
                  label={splitClipLabel(item)}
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
    </>
  );
}

/** Both halves of the panel in the page's preview pane: each half draws its area's stats like the full-screen preview. */
export function TryxSplitPreview({ split, media, fullThumb, selected, onSelectArea, canvasRef, previewHeightPx, sensorsByGroup, wholeNumbers, clock, interactive, rotation, values, onValueChange }: {
  split: TryxSplitSnapshot;
  selected: TryxSplitArea;
  onSelectArea: (area: TryxSplitArea) => void;
  media: TryxMediaItem[];
  fullThumb: string | null;
  canvasRef: RefObject<HTMLDivElement | null>;
  previewHeightPx: number;
  sensorsByGroup: TryxSensorsByGroup;
  wholeNumbers: boolean;
  clock: TryxClockPreviewContext;
  interactive: boolean;
  /** Clips are stored turned with the screen, so a 180 screen turns each thumbnail back. */
  rotation: number;
  values: Record<TryxSplitArea, TryxOverlayValue | null>;
  onValueChange: (area: TryxSplitArea, value: TryxOverlayValue) => void;
}) {
  const { t } = useTranslation();
  const waiting = !!split.waitingForClips;
  const halfRefs: Record<TryxSplitArea, RefObject<HTMLDivElement | null>> = {
    left: useRef<HTMLDivElement | null>(null),
    right: useRef<HTMLDivElement | null>(null),
  };
  return (
    <>
    <div
      ref={canvasRef}
      className={`${styles.previewCanvas} ${styles.splitPreview}`}
      style={waiting && fullThumb ? { backgroundImage: `url(${fullThumb})`, backgroundSize: 'cover', backgroundPosition: 'center' } : undefined}
    >
      {TRYX_SPLIT_AREAS.map(area => {
        const overlay = splitAreaOverlay(split, area);
        const thumb = findSplitClip(media, splitAreaMedia(split, area))?.thumb;
        const value = values[area];
        const align = value?.align ?? 'left';
        const badgeSide: CSSProperties = align === 'right' ? { right: '4%' } : align === 'center' ? { left: '50%', transform: 'translateX(-50%)' } : { left: '4%' };
        return (
          // Pointer-only: the Left/Right switch is the one accessible control for the choice.
          <div
            key={area}
            ref={halfRefs[area]}
            data-split-area={area}
            aria-hidden="true"
            className={`${styles.splitPreviewArea} ${selected === area ? styles.splitPreviewAreaSelected : ''}`}
            onPointerDown={() => onSelectArea(area)}
          >
            {thumb && !waiting && (
              <div
                className={styles.splitPreviewMedia}
                style={{ backgroundImage: `url(${thumb})`, transform: rotation === 180 ? 'rotate(180deg)' : undefined }}
              />
            )}
            {!waiting && (
              <>
                {value && <TryxOverlayStats
                  value={value}
                  onChange={next => onValueChange(area, next)}
                  containerRef={halfRefs[area]}
                  previewHeightPx={previewHeightPx}
                  sensorsByGroup={sensorsByGroup}
                  wholeNumbers={wholeNumbers}
                  clock={clock}
                  interaction={interactive ? 'pointer' : 'none'}
                />}
                {(overlay.cpuBadge || overlay.gpuBadge) && (
                  <span
                    className={`${styles.splitPreviewBadges} ${splitBadgeSize(overlay) === 'large' ? styles.splitPreviewBadgesLarge : ''}`}
                    style={badgeSide}
                  >
                    {overlay.cpuBadge && <span className={styles.splitPreviewBadge}>CPU</span>}
                    {overlay.gpuBadge && <span className={styles.splitPreviewBadge}>GPU</span>}
                  </span>
                )}
              </>
            )}
          </div>
        );
      })}
    </div>
    {waiting && <Notice tone="warning" role="status">{t('devices.tryx.splitWaitingForClips')}</Notice>}
    </>
  );
}
