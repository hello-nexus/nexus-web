import { useEffect, useState } from 'react';
import { fetchObsConfig, saveObsConfig } from '../../../api/obs';
import type { WidgetSettingsProps } from '../types';
import {
  SettingsActions,
  SettingsButton,
  SettingsInput,
  SettingsRow,
  SettingsSaved,
  SettingsSection,
} from '../common/SettingsRow/SettingsRow';
import { DesktopOnlyBadge } from '../../../components/common/DesktopOnlyBadge/DesktopOnlyBadge';
import { useCanEditFreeText } from '../common/usePanelKeyboard';
import { useTranslation } from '../../../lib/i18n';

export function ObsSettings({ surface, desktopEditor }: WidgetSettingsProps) {
  const { t } = useTranslation();
  const hasKeyboard = useCanEditFreeText(surface, desktopEditor);
  const [host, setHost] = useState('127.0.0.1');
  const [port, setPort] = useState('4455');
  const [password, setPassword] = useState('');
  const [hasPassword, setHasPassword] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    fetchObsConfig().then(config => {
      if (!config) return;
      setHost(config.host || '127.0.0.1');
      setPort(String(config.port || 4455));
      setHasPassword(config.hasPassword);
    });
  }, []);

  const save = async (clearPassword = false) => {
    const parsedPort = Number.parseInt(port, 10);
    await saveObsConfig({
      host: host.trim() || '127.0.0.1',
      port: Number.isFinite(parsedPort) ? parsedPort : 4455,
      ...(password.length > 0 || clearPassword ? { password: clearPassword ? '' : password } : {}),
    });
    setHasPassword(!clearPassword && (password.length > 0 || hasPassword));
    setPassword('');
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1200);
  };

  // Host, port and password are all typed, so a panel with no keyboard sets them from the desktop.
  if (!hasKeyboard) {
    return <SettingsSection title={t('panel.widget.obs.settings.title')}><DesktopOnlyBadge /></SettingsSection>;
  }

  return (
    <SettingsSection
      title={t('panel.widget.obs.settings.title')}
      description={(
        <p>
          {t('panel.widget.obs.settings.hint.before')}{' '}
          {/* eslint-disable-next-line i18next/no-literal-string -- OBS's own menu path */}
          <code>Tools &gt; WebSocket Server Settings</code>
          {t('panel.widget.obs.settings.hint.after')}
        </p>
      )}
    >
      <SettingsRow label={t('panel.widget.obs.settings.host')}>
        <SettingsInput
          type="text"
          value={host}
          onChange={e => setHost(e.target.value)}
          onBlur={() => save()}
          placeholder="127.0.0.1"
        />
      </SettingsRow>
      <SettingsRow label={t('panel.widget.obs.settings.port')}>
        <SettingsInput
          type="number"
          min={1}
          max={65535}
          value={port}
          onChange={e => setPort(e.target.value)}
          onBlur={() => save()}
          placeholder="4455"
        />
      </SettingsRow>
      <SettingsRow label={t('panel.widget.obs.settings.password')}>
        <SettingsInput
          type="password"
          value={password}
          onChange={e => setPassword(e.target.value)}
          placeholder={hasPassword ? t('panel.widget.obs.settings.passwordConfigured') : t('panel.widget.obs.settings.passwordOptional')}
        />
      </SettingsRow>
      <SettingsActions>
        <SettingsButton onClick={() => save()}>
          {t('panel.widget.obs.settings.save')}
        </SettingsButton>
        {hasPassword && (
          <SettingsButton variant="muted" onClick={() => save(true)}>
            {t('panel.widget.obs.settings.clearPassword')}
          </SettingsButton>
        )}
        {saved && <SettingsSaved>{t('panel.widget.obs.settings.saved')}</SettingsSaved>}
      </SettingsActions>
    </SettingsSection>
  );
}
