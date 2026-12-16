import { useState } from 'react';
import { clearClipboardHistory, setClipboardHistoryPaused, type ClipboardHistoryPayload } from '../../../api/clipboardHistory';
import { InlineError } from '../../../components/common/InlineError/InlineError';
import { useTranslation } from '../../../lib/i18n';
import { SettingsButton, SettingsRow, SettingsSection, SettingsToggle } from '../common/SettingsRow/SettingsRow';
import { useClipboardHistory } from './useClipboardHistory';

/** Edit section: the history recording switch and Clear all live here, not in the widget body. */
export function ClipboardSettings() {
  const { t } = useTranslation();
  const { payload, apply } = useClipboardHistory(true);
  const [failed, setFailed] = useState(false);

  const run = async (action: () => Promise<ClipboardHistoryPayload | null>) => {
    const res = await action();
    setFailed(!res);
    apply(res);
  };

  const ready = payload?.supported === true;
  return (
    <SettingsSection>
      <SettingsToggle
        label={t('panel.widget.clipboard.record')}
        description={t('panel.widget.clipboard.recordHint')}
        checked={ready && !payload.paused}
        disabled={!ready}
        onChange={next => void run(() => setClipboardHistoryPaused(!next))}
      />
      <SettingsRow label={t('panel.widget.clipboard.clear')}>
        <SettingsButton
          variant="muted"
          disabled={!ready || payload.items.length === 0}
          onClick={() => void run(clearClipboardHistory)}
        >
          {t('panel.widget.clipboard.clear')}
        </SettingsButton>
      </SettingsRow>
      {failed && <InlineError>{t('panel.widget.clipboard.actionFailed')}</InlineError>}
    </SettingsSection>
  );
}

export default ClipboardSettings;
