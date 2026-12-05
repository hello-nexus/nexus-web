import { Square, X } from 'lucide-react';
import classNames from 'classnames';
import { useTranslation } from '../lib/i18n';
import { WingmanIcon } from '../components/icons/WingmanIcon';
import { HoverTooltip } from '../components/common/HoverTooltip/HoverTooltip';
import { Spinner } from '../components/common/Spinner/Spinner';
import { Button } from '../components/common/Button/Button';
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

interface WingmanProgressCardProps {
  question: string;
  seconds: number;
  canStop: boolean;
  onStop: () => void;
  onOpen: () => void;
}

/** The banner surface while an ask runs: not an option. Open Wingman is always available (the ask keeps running into the page), and Stop ends it. */
export function WingmanProgressCard({ question, seconds, canStop, onStop, onOpen }: WingmanProgressCardProps) {
  const { t } = useTranslation();
  return (
    <div className={classNames(styles.banner, styles.progress)} role="region" aria-live="polite" aria-label={t('wingman.title')}>
      <span className={styles.promptRow}>
        <WingmanIcon size={28} className={styles.icon} aria-hidden />
        <span className={classNames(styles.prompt, 'selectable')}>{question}</span>
      </span>
      <span className={styles.status}>
        <Spinner size={14} />
        <span>{t('wingman.usage.duration', { seconds })}</span>
        <Button className={styles.open} size="sm" icon={<WingmanIcon size={12} />} onClick={onOpen}>
          {t('wingman.openPage')}
        </Button>
        <Button size="sm" icon={<Square size={12} />} disabled={!canStop} onClick={onStop}>
          {t('wingman.input.stop')}
        </Button>
      </span>
    </div>
  );
}
