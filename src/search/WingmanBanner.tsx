import { X } from 'lucide-react';
import { useTranslation } from '../lib/i18n';
import { WingmanIcon } from '../components/icons/WingmanIcon';
import { HoverTooltip } from '../components/common/HoverTooltip/HoverTooltip';
import styles from './WingmanBanner.module.scss';

export const WINGMAN_BANNER_HINT_ID = 'wingman-banner';

/** Shown until dismissed, and hidden once a provider is available; unknown status or hint state shows nothing. */
export function shouldShowWingmanBanner(o: { devTools: boolean; online: boolean; available: boolean | undefined; dismissed: boolean | null }): boolean {
  return o.devTools && o.online && o.available === false && o.dismissed === false;
}

interface WingmanBannerProps {
  onOpen: () => void;
  onDismiss: () => void;
}

/** Search dropdown promo for Wingman: the body opens the page, the X dismisses it for good. */
export function WingmanBanner({ onOpen, onDismiss }: WingmanBannerProps) {
  const { t } = useTranslation();
  return (
    <div className={styles.banner}>
      <button type="button" className={styles.body} onClick={onOpen}>
        <WingmanIcon size={28} className={styles.icon} aria-hidden />
        <span className={styles.text}>
          <span className={styles.title}>{t('wingman.title')}</span>
          <span className={styles.tagline}>{t('wingman.banner.tagline')}</span>
        </span>
      </button>
      <HoverTooltip body={t('wingman.banner.dismiss')}>
        <button type="button" className={styles.dismiss} onClick={onDismiss} aria-label={t('wingman.banner.dismiss')}>
          <X size={14} aria-hidden />
        </button>
      </HoverTooltip>
    </div>
  );
}
