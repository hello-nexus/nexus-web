import { useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { SettingsSection } from '../../common/SettingsSection/SettingsSection';
import { SettingRow } from '../../common/SettingRow/SettingRow';
import { Button } from '../../common/Button/Button';
import { ChipGroup } from '../../common/ChipGroup/ChipGroup';
import { MonitorActivity } from '../../icons/monitorActivityIcon';
import { useTranslation } from '../../../lib/i18n';
import type { PerfOverlayMode } from '../../../api/perfOverlay';
import { PerfOverlayModal } from './PerfOverlayModal';
import { usePerfOverlay } from './usePerfOverlay';

const MODE_OPTIONS: readonly { mode: PerfOverlayMode; labelKey: string }[] = [
  { mode: 'off', labelKey: 'settings.perfOverlay.visibility.off' },
  { mode: 'always', labelKey: 'settings.perfOverlay.visibility.always' },
  { mode: 'games', labelKey: 'settings.perfOverlay.visibility.games' },
];

/** Native on-screen stats overlay (Windows only, drawn by the overlay helper): the visibility selector here, everything else in the modal. */
export function PerfOverlaySection({ serviceOnline, platform }: { serviceOnline: boolean; platform: string }) {
  const { t } = useTranslation();
  const isWindows = platform === 'windows';
  const api = usePerfOverlay(serviceOnline, isWindows);
  const [open, setOpen] = useState(false);
  const { state, apply } = api;

  if (!isWindows || state?.supported !== true) return null;

  return (
    <SettingsSection title={t('settings.perfOverlay.title')}>
      <SettingRow
        label={t('settings.perfOverlay.master.label')}
        description={t('settings.perfOverlay.master.description')}
        icon={<MonitorActivity />}
        iconLeading="subtle"
        anchorId="set-perf-overlay"
        disabled={!serviceOnline}
      >
        <ChipGroup
          ariaLabel={t('settings.perfOverlay.master.label')}
          activeKey={state.mode}
          onChange={k => { void apply({ mode: k as PerfOverlayMode }); }}
          options={MODE_OPTIONS.map(o => ({ key: o.mode, label: t(o.labelKey), disabled: !serviceOnline }))}
        />
      </SettingRow>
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
