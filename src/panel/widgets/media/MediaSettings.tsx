import type { WidgetSettingsProps } from '../types';
import { useTranslation } from '../../../lib/i18n';
import { useAudioDevices } from '../../../hooks/useAudioDevices';
import { useMedia } from '../../../hooks/useMedia';
import { SettingsSection, SettingsSelect, SettingsToggle, SettingsHint } from '../common/SettingsRow/SettingsRow';
import { MEDIA_VISUALIZER_EFFECTS, normalizeVisualizerEffect, visualizerLabelKey } from './mediaVisualizers';
import { MEDIA_VOLUME_MODES, mediaShowsVolume, normalizeVolumeMode } from './mediaVolumeTarget';
import { mediaAppName, mediaPreferredApp } from './mediaActiveSession';
import { setLyricsEnabled, useLyricsEnabled } from './mediaLyrics';
import styles from './MediaSettings.module.scss';

export function MediaSettings({ widget, onUpdate }: WidgetSettingsProps) {
  const { t } = useTranslation();
  const visualizer = widget.config?.visualizer === true;
  const effect = normalizeVisualizerEffect(widget.config?.visualizerEffect);
  const showVolume = mediaShowsVolume(widget);
  const volumeMode = normalizeVolumeMode(widget.config?.volumeTarget);
  const deviceId = typeof widget.config?.volumeDeviceId === 'string' ? widget.config.volumeDeviceId : '';
  const deviceName = typeof widget.config?.volumeDeviceName === 'string' ? widget.config.volumeDeviceName : '';
  const { outputs } = useAudioDevices(showVolume && volumeMode === 'output');
  const { sessions } = useMedia(true);
  const preferredApp = mediaPreferredApp(widget);
  const lyricsEnabled = useLyricsEnabled();

  const openApps = [...new Set(Object.values(sessions).map(mediaAppName))]
    .filter(name => name.length > 0)
    .sort((a, b) => a.localeCompare(b));
  const appOptions = [
    { value: '', label: t('panel.media.app.auto') },
    ...openApps.map(name => ({ value: name, label: name })),
  ];
  // A preferred app that is closed stays selected.
  if (preferredApp && !openApps.includes(preferredApp)) {
    appOptions.push({ value: preferredApp, label: preferredApp });
  }

  const deviceOptions = [
    { value: '', label: t('panel.media.volumeTarget.systemDefault') },
    ...outputs.map(d => ({ value: d.id, label: d.name })),
  ];
  // An unplugged pick stays selected under the name captured when it was chosen.
  if (deviceId && !outputs.some(d => d.id === deviceId)) {
    deviceOptions.push({ value: deviceId, label: deviceName || deviceId });
  }

  return (
    <div className={styles.container}>
      <SettingsSection title={t('panel.media.app.label')}>
        <SettingsSelect
          label={t('panel.media.app.preferred')}
          value={preferredApp}
          options={appOptions}
          onChange={value => onUpdate({ preferredApp: value })}
        />
        <SettingsHint>{t(preferredApp ? 'panel.media.app.hint.preferred' : 'panel.media.app.hint.auto')}</SettingsHint>
      </SettingsSection>
      <SettingsSection title={t('panel.media.volumeTarget.label')}>
        <SettingsToggle
          label={t('panel.media.volumeTarget.show')}
          checked={showVolume}
          onChange={value => onUpdate({ showVolume: value })}
        />
        {showVolume && (
          <>
            <SettingsToggle
              label={t('panel.media.volumeTarget.showSource')}
              checked={widget.config?.showSource === true}
              onChange={value => onUpdate({ showSource: value })}
            />
            <SettingsSelect
              label={t('panel.media.volumeTarget.mode')}
              value={volumeMode}
              options={MEDIA_VOLUME_MODES.map(mode => ({ value: mode, label: t(`panel.media.volumeTarget.${mode}`) }))}
              onChange={value => onUpdate({ volumeTarget: value })}
            />
            {volumeMode === 'output' && (
              <SettingsSelect
                label={t('panel.media.volumeTarget.device')}
                value={deviceId}
                options={deviceOptions}
                onChange={value => onUpdate({
                  volumeDeviceId: value,
                  volumeDeviceName: outputs.find(d => d.id === value)?.name ?? '',
                })}
              />
            )}
            <SettingsHint>{t(`panel.media.volumeTarget.hint.${volumeMode}`)}</SettingsHint>
          </>
        )}
      </SettingsSection>
      <SettingsSection title={t('panel.media.visualizer.label')}>
        <SettingsToggle
          label={t('panel.media.liveBackground.toggle')}
          checked={widget.config?.liveBackground === true}
          onChange={value => onUpdate({ liveBackground: value })}
        />
        <SettingsToggle
          label={t('panel.media.visualizer.startOn')}
          checked={visualizer}
          onChange={value => onUpdate({ visualizer: value })}
        />
        <SettingsSelect
          label={t('panel.media.visualizer.effect')}
          value={effect}
          options={MEDIA_VISUALIZER_EFFECTS.map(key => ({ value: key, label: t(visualizerLabelKey(key)) }))}
          onChange={value => onUpdate({ visualizerEffect: value })}
        />
        <SettingsHint>{t('panel.media.visualizer.hint')}</SettingsHint>
      </SettingsSection>
      <SettingsSection title={t('panel.media.lyrics.label')}>
        <SettingsToggle
          label={t('panel.media.lyrics.show')}
          checked={lyricsEnabled}
          onChange={value => { void setLyricsEnabled(value); }}
        />
        <SettingsHint>{t('panel.media.lyrics.hint')}</SettingsHint>
        {lyricsEnabled && (widget.size === '2x4' || widget.size === '4x4') && (
          <SettingsToggle
            label={t('panel.media.lyrics.view')}
            checked={widget.config?.lyricsView === true}
            onChange={value => onUpdate({ lyricsView: value })}
          />
        )}
      </SettingsSection>
    </div>
  );
}

export default MediaSettings;
