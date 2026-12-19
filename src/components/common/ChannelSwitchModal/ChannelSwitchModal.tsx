import { useEffect, useState, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { DeviceModal } from '../DeviceModal/DeviceModal';
import { Button } from '../Button/Button';
import { Spinner } from '../Spinner/Spinner';
import { UpdateModal } from '../UpdateModal/UpdateModal';
import { getChannelTarget, type ChannelTarget, type UpdateChannel } from '../../../api/update';
import { savePreferences } from '../../../api/profiles';
import { useTranslation } from '../../../lib/i18n';
import { manualDownloadUrl, previewState } from './channelSwitchState';
import styles from './ChannelSwitchModal.module.scss';

interface ChannelSwitchModalProps {
  open: boolean;
  channel: UpdateChannel;
  onClose: () => void;
}

// Confirms a switch of update channel, then hands the install to the update
// modal in switch mode, which cannot be dismissed until it fails for good.
export function ChannelSwitchModal({ open, channel, onClose }: ChannelSwitchModalProps) {
  const { t } = useTranslation();
  // null while loading, undefined when the lookup got no answer.
  const [target, setTarget] = useState<ChannelTarget | null | undefined>(null);
  const [attempt, setAttempt] = useState(0);
  const [running, setRunning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setRunning(false);
    setSaveFailed(false);
    setTarget(null);
    getChannelTarget(channel).then(res => {
      if (!cancelled) setTarget(res ?? undefined);
    });
    return () => { cancelled = true; };
  }, [open, channel, attempt]);

  const state = previewState(target);
  const channelLabel = t(channel === 'beta' ? 'settings.updates.channel.beta' : 'settings.updates.channel.production');
  const title = t(channel === 'beta' ? 'update.switch.titleBeta' : 'update.switch.titleProduction');

  if (running && target) {
    return (
      <UpdateModal
        open={open}
        onClose={onClose}
        status={null}
        autoCheck={false}
        startedInstall
        channelSwitch={{ channel, version: target.version }}
        onSwitchRestart={() => setAttempt(a => a + 1)}
      />
    );
  }

  // The build already runs this channel's latest release, so only what updates follow changes.
  const followChannel = async () => {
    setSaving(true);
    setSaveFailed(false);
    const saved = await savePreferences({ update: { updateChannel: channel } });
    setSaving(false);
    if (saved === null) {
      setSaveFailed(true);
      return;
    }
    onClose();
  };

  const openDownload = () => {
    if (target) window.open(manualDownloadUrl(target), '_blank', 'noopener,noreferrer');
  };

  let footer: ReactNode;
  let cancelLabel = t('confirm.cancel');
  if (state === 'failed') {
    cancelLabel = t('update.modal.close');
    footer = <Button tone="accent" size="md" onClick={() => setAttempt(a => a + 1)}>{t('update.switch.tryAgain')}</Button>;
  } else if (state === 'noRelease') {
    cancelLabel = t('update.modal.close');
  } else if (state === 'alreadyOn' && target) {
    footer = (
      <Button tone="accent" size="md" loading={saving} onClick={() => void followChannel()}>
        {t('update.switch.useChannel', { channel: channelLabel })}
      </Button>
    );
  } else if (state === 'manual' && target) {
    cancelLabel = t('update.modal.close');
    footer = <Button tone="accent" size="md" onClick={openDownload}>{t('update.modal.download')}</Button>;
  } else if (state === 'ready' && target) {
    footer = (
      <Button tone="accent" size="md" onClick={() => setRunning(true)}>
        {t('update.switch.install', { version: target.version })}
      </Button>
    );
  }

  return (
    <DeviceModal open={open} onClose={onClose} title={title} icon={<RefreshCw size={18} />} noRep fit footer={footer} cancelLabel={cancelLabel}>
      <div className={styles.modal}>
        {state === 'loading' && (
          <div className={styles.centered} role="status">
            <Spinner size={28} />
            <span>{t('update.switch.loading')}</span>
          </div>
        )}

        {state === 'failed' && (
          <>
            <p className={styles.error}>{t('update.switch.loadFailed', { channel: channelLabel })}</p>
          </>
        )}

        {state === 'noRelease' && (
          <>
            <p className={styles.text}>{t('update.switch.noRelease', { channel: channelLabel })}</p>
          </>
        )}

        {state === 'alreadyOn' && target && (
          <>
            <p className={styles.text}>{t('update.switch.alreadyOn', { version: target.version, channel: channelLabel })}</p>
            {saveFailed && <p className={styles.error}>{t('update.switch.saveFailed')}</p>}
          </>
        )}

        {state === 'manual' && target && (
          <>
            <p className={styles.text}>{t('update.switch.manual', { version: target.version })}</p>
          </>
        )}

        {state === 'ready' && target && (
          <>
            <p className={styles.text}>{t('update.switch.body', { version: target.version })}</p>
            <p className={styles.note}>{t(channel === 'beta' ? 'update.switch.noteBeta' : 'update.switch.noteProduction')}</p>
          </>
        )}
      </div>
    </DeviceModal>
  );
}
