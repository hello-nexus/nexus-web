import { Smartphone } from 'lucide-react';
import { DeviceModal } from '../components/common/DeviceModal/DeviceModal';
import { PairRemoteContent, formatConnectedDevices } from '../components/common/PairRemote/PairRemoteContent';
import { useTranslation } from '../lib/i18n';
import { FooterDot, SidebarFooterRow } from './SidebarFooterRow';
import { ICON_SIZE } from './sidebarNav';

export function PairPhoneButton({ connectedCount, remoteEnabled, disabled, compact, onClick }: {
  connectedCount: number;
  remoteEnabled: boolean;
  disabled: boolean;
  compact: boolean;
  onClick: () => void;
}) {
  const { t } = useTranslation();
  const connected = remoteEnabled && connectedCount > 0;
  const countLabel = remoteEnabled
    ? formatConnectedDevices(connectedCount, t)
    : t('phonePair.killswitch.offLabel');
  // Quiet by default: a count shows only while phones are connected, and the off label only while remote is off.
  const right = !remoteEnabled
    ? t('phonePair.killswitch.offLabel')
    : connected ? <><FooterDot />{connectedCount}</> : undefined;
  return (
    <SidebarFooterRow
      icon={<Smartphone size={ICON_SIZE} />}
      label={t('phonePair.title')}
      ariaLabel={`${t('phonePair.title')} - ${countLabel}`}
      right={right}
      dot={connected}
      compact={compact}
      disabled={disabled}
      onClick={onClick}
    />
  );
}

export function PairPhoneModal({ open, connectedCount, remoteEnabled, onRemoteEnabledChange, onClose }: {
  open: boolean;
  connectedCount: number;
  remoteEnabled: boolean;
  onRemoteEnabledChange: (next: boolean) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  if (!open) return null;
  return (
    <DeviceModal open={open} onClose={onClose} title={t('phonePair.title')} icon={<Smartphone size={18} />} wide>
      <PairRemoteContent
        active={open}
        layout="grid"
        connectedCount={connectedCount}
        remoteEnabled={remoteEnabled}
        onRemoteEnabledChange={onRemoteEnabledChange}
      />
    </DeviceModal>
  );
}
