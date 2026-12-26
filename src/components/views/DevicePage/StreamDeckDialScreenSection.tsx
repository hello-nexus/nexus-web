import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import { Button } from '../../common/Button/Button';
import { ColorPickerWithPresets } from '../../common/ColorPickerWithPresets/ColorPickerWithPresets';
import { MediaCropper, type NormalizedCrop } from '../../common/MediaCropper/MediaCropper';
import { SettingRow, SettingToggle } from '../../common/SettingRow/SettingRow';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { BG_PRESETS_DARK } from '../../../panel/background/panelBackground';
import { resizeDeckImage } from '../../../panel/widgets/deck/resizeDeckImage';
import { useDeckImage } from '../../../panel/widgets/deck/useDeckImage';
import { uploadDeckImage } from '../../../api/deckImages';
import { useTranslation } from '../../../lib/i18n';
import type { StreamDeckSummary } from '../../../api/streamdeck';
import styles from './StreamDeckDialScreenSection.module.scss';

/** The service's dark background when a deck has none set (DeckStripRenderer.Background). */
export const DEFAULT_DIAL_SCREEN_BACKGROUND = '#0b0e13';

export interface DialScreenChanges {
  /** '' restores the default. */
  onBackgroundChange: (hex: string) => void;
  /** '' removes the image. Resolves false when the service refuses it (no still picture to draw). */
  onBackgroundImageChange: (id: string) => Promise<boolean>;
  onSplitChange: (split: boolean) => void;
}

/** Background and layout of a touch strip or dial screen; renders nothing for other decks. */
export function StreamDeckDialScreenSection({ deck, onBackgroundChange, onBackgroundImageChange, onSplitChange }: { deck: StreamDeckSummary } & DialScreenChanges) {
  const { t } = useTranslation();
  const fileRef = useRef<HTMLInputElement>(null);
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  useEffect(() => {
    if (cropSrc) return () => URL.revokeObjectURL(cropSrc);
  }, [cropSrc]);
  const [uploading, setUploading] = useState(false);
  const [uploadFailed, setUploadFailed] = useState(false);
  const image = useDeckImage(deck.dialScreenBackgroundImage ?? undefined);
  const screen = deck.screen;
  if (screen?.kind !== 'touchStrip' && screen?.kind !== 'dialScreen') return null;
  const background = deck.dialScreenBackground ?? '';
  const imageId = deck.dialScreenBackgroundImage ?? '';

  const onFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCropSrc(URL.createObjectURL(file));
  };

  const onCrop = async (crop: NormalizedCrop) => {
    if (!cropSrc) return;
    setUploading(true);
    try {
      // JPEG keeps a photo at screen size under the deck image store's still-image cap.
      const blob = await resizeDeckImage(cropSrc, crop, false, { width: screen.width, height: screen.height, type: 'image/jpeg' });
      const id = await uploadDeckImage(blob, 'dial-screen.jpg');
      setUploadFailed(!(id && await onBackgroundImageChange(id)));
    } catch {
      setUploadFailed(true);
    } finally {
      setUploading(false);
      setCropSrc(null);
    }
  };

  return (
    <SettingsSection
      title={t(screen.kind === 'touchStrip' ? 'devices.streamdeck.dialScreen.touchStripTitle' : 'devices.streamdeck.dialScreen.title')}
      description={t('devices.streamdeck.dialScreen.background')}
    >
      <ColorPickerWithPresets
        value={background}
        presets={BG_PRESETS_DARK}
        fallback={DEFAULT_DIAL_SCREEN_BACKGROUND}
        onCommit={onBackgroundChange}
        allowCustom
        extraSwatch={{
          color: DEFAULT_DIAL_SCREEN_BACKGROUND,
          label: t('devices.streamdeck.dialScreen.backgroundDefault'),
          selected: !background,
          onSelect: () => onBackgroundChange(''),
        }}
      />
      <SettingRow label={t('devices.streamdeck.dialScreen.image')} description={t('devices.streamdeck.dialScreen.imageHint')}>
        <div className={styles.imageRow}>
          {imageId && image.url && (
            <img className={styles.thumb} src={image.url} alt="" style={{ aspectRatio: `${screen.width} / ${screen.height}` }} />
          )}
          <Button type="button" size="sm" tone="neutral" icon={<ImagePlus size={14} aria-hidden />} loading={uploading} onClick={() => fileRef.current?.click()}>
            {t(imageId ? 'devices.streamdeck.dialScreen.imageReplace' : 'devices.streamdeck.dialScreen.imageChoose')}
          </Button>
          {imageId && (
            <Button type="button" size="sm" tone="ghost" icon={<Trash2 size={14} aria-hidden />} aria-label={t('devices.streamdeck.dialScreen.imageRemove')} onClick={() => void onBackgroundImageChange('')} />
          )}
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className={styles.hiddenInput} onChange={onFile} aria-hidden tabIndex={-1} />
        </div>
      </SettingRow>
      {uploadFailed && <p className={styles.error} role="alert">{t('panel.iconPicker.uploadFailed')}</p>}
      {deck.dialScreenSplit != null && (
        <SettingToggle
          label={t('devices.streamdeck.dialScreen.split')}
          description={t('devices.streamdeck.dialScreen.splitHint')}
          checked={deck.dialScreenSplit}
          onChange={onSplitChange}
        />
      )}
      {cropSrc && (
        <MediaCropper
          src={cropSrc}
          aspect={screen.width / screen.height}
          busy={uploading}
          onConfirm={crop => void onCrop(crop)}
          onCancel={() => setCropSrc(null)}
        />
      )}
    </SettingsSection>
  );
}
