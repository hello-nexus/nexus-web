import { useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { SettingRow, SettingToggle } from '../../common/SettingRow/SettingRow';
import { Button } from '../../common/Button/Button';
import { MonitorActivity } from '../../icons/monitorActivityIcon';
import { useTranslation } from '../../../lib/i18n';
import { PerfOverlayModal } from './PerfOverlayModal';
import { usePerfOverlay } from './usePerfOverlay';

/** Native on-screen stats overlay (Windows only, drawn by the overlay helper): the on/off switch here, everything else in the modal. */
export function PerfOverlaySection({ serviceOnline, platform }: { serviceOnline: boolean; platform: string }) {
  const { t } = useTranslation();
  const isWindows = platform === 'windows';
  const api = usePerfOverlay(serviceOnline, isWindows);
  const [open, setOpen] = useState(false);
  const { state, apply } = api;

  if (!isWindows || state?.supported !== true) return null;

  return (
    <SettingsSection title={t('settings.perfOverlay.title')}>
      <SettingToggle
        label={t('settings.perfOverlay.master.label')}
        description={t('settings.perfOverlay.master.description')}
        icon={<MonitorActivity />}
        iconLeading="subtle"
        anchorId="set-perf-overlay"
        checked={state.enabled}
        onChange={v => { void apply({ enabled: v }); }}
        disabled={!serviceOnline}
      />
      <SettingRow
        label={t('settings.perfOverlay.customize.label')}
        description={t('settings.perfOverlay.customize.description')}
        icon={<SlidersHorizontal />}
        iconLeading="subtle"
      >
        <Button type="button" size="sm" onClick={() => setOpen(true)} disabled={!serviceOnline}>
          {t('settings.perfOverlay.customize.action')}
        </Button>
      </SettingRow>
      <PerfOverlayModal open={open} onClose={() => setOpen(false)} api={api} serviceOnline={serviceOnline} />
    </SettingsSection>
  );
}
