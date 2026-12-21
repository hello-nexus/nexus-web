import { useEffect, useState, type RefObject } from 'react';
import { Fan } from 'lucide-react';
import { fetchOnboardingStatus } from '../../../api/onboarding';
import { useDevices } from '../../../hooks/useDevices';
import { useOnboardingHint } from '../../../hooks/useOnboardingHint';
import { useTranslation } from '../../../lib/i18n';
import { DashboardBannerCard } from './DashboardBanner';

export const LIANLI_AVAILABLE_BANNER_ID = 'lianli-available-banner';

/**
 * Tells an install upgraded from a stable build, once, that its Lian Li devices
 * can now be turned on; the service flags the installs it kept off.
 */
export function LianLiAvailableBanner({ gridHostRef, onOpenDevices }: { gridHostRef: RefObject<HTMLElement | null>; onOpenDevices: () => void }) {
  const hint = useOnboardingHint(LIANLI_AVAILABLE_BANNER_ID);
  const [flagged, setFlagged] = useState(false);
  useEffect(() => {
    if (hint.dismissed !== false) return;
    let cancelled = false;
    void fetchOnboardingStatus().catch(() => null).then(r => { if (!cancelled) setFlagged(r?.lianLiAvailableNotice === true); });
    return () => { cancelled = true; };
  }, [hint.dismissed]);
  return hint.dismissed === false && flagged
    ? <Banner gridHostRef={gridHostRef} dismiss={hint.dismiss} onOpenDevices={onOpenDevices} />
    : null;
}

function Banner({ gridHostRef, dismiss, onOpenDevices }: { gridHostRef: RefObject<HTMLElement | null>; dismiss: () => void; onOpenDevices: () => void }) {
  const { t } = useTranslation();
  const { devices } = useDevices(true);
  const offLianLi = devices.some(d => d.id.startsWith('lianli') && d.connected && d.supportsNexusControl === true && d.nexusControlEnabled === false);
  if (!offLianLi) return null;
  return (
    <DashboardBannerCard
      gridHostRef={gridHostRef}
      icon={<Fan size={22} />}
      title={t('dashboard.banner.lianLi.title')}
      body={t('dashboard.banner.lianLi.body')}
      cta={t('dashboard.banner.lianLi.open')}
      onOpen={() => { dismiss(); onOpenDevices(); }}
      onDismiss={dismiss}
    />
  );
}
