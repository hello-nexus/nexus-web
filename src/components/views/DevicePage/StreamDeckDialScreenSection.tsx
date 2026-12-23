import { ColorPickerWithPresets } from '../../common/ColorPickerWithPresets/ColorPickerWithPresets';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { BG_PRESETS_DARK } from '../../../panel/background/panelBackground';
import { useTranslation } from '../../../lib/i18n';
import type { StreamDeckSummary } from '../../../api/streamdeck';

/** The service's dark background when a deck has none set (DeckStripRenderer.Background). */
export const DEFAULT_DIAL_SCREEN_BACKGROUND = '#0b0e13';

/** Background of a touch strip or dial screen; renders nothing for other decks. */
export function StreamDeckDialScreenSection({ deck, onBackgroundChange }: {
  deck: StreamDeckSummary;
  /** '' restores the default. */
  onBackgroundChange: (hex: string) => void;
}) {
  const { t } = useTranslation();
  const kind = deck.screen?.kind;
  if (kind !== 'touchStrip' && kind !== 'dialScreen') return null;
  const background = deck.dialScreenBackground ?? '';
  return (
    <SettingsSection
      title={t(kind === 'touchStrip' ? 'devices.streamdeck.dialScreen.touchStripTitle' : 'devices.streamdeck.dialScreen.title')}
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
    </SettingsSection>
  );
}
