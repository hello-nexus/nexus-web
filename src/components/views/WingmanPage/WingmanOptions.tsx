import { ArrowUpRight } from 'lucide-react';
import { useTranslation } from '../../../lib/i18n';
import type { WingmanOption } from '../../../api/wingman';
import { Button } from '../../common/Button/Button';
import { useCommandPaletteOptional } from '../../../search/CommandPaletteContext';
import { openDestination, wingmanDestination } from './wingmanDestinations';
import styles from './WingmanOptions.module.scss';

interface WingmanOptionsProps {
  options: readonly WingmanOption[];
  disabled?: boolean;
  /** Receives the tapped option's prompt, to send as the next ask. */
  onPick: (prompt: string) => void;
  /** Called after an open option navigated, so a floating surface can close. */
  onOpened?: () => void;
}

/** Big stacked choices under the latest answer: a prompt sends it, an open option navigates in the app. */
export function WingmanOptions({ options, disabled, onPick, onOpened }: WingmanOptionsProps) {
  const { t } = useTranslation();
  const host = useCommandPaletteOptional()?.host ?? null;
  // An open option with no known destination, or no navigation host (kiosk), would be a dead button.
  const shown = options.filter((o) => (o.prompt !== undefined && o.prompt !== '') || (o.open !== undefined && host !== null && wingmanDestination(o.open) !== null));
  if (shown.length === 0) return null;
  const openOption = (option: WingmanOption) => {
    if (option.open === undefined || !host) return;
    if (openDestination(host, option.open, option.with)) onOpened?.();
  };
  return (
    <div className={styles.options} role="group" aria-label={t('wingman.options')}>
      {shown.slice(0, 4).map((option, i) => (
        <Button
          key={`${i}-${option.label}`}
          size="lg"
          tone="accent"
          block
          disabled={disabled && option.open === undefined}
          icon={option.open !== undefined ? <ArrowUpRight size={16} aria-hidden /> : undefined}
          onClick={() => { if (option.open !== undefined) openOption(option); else if (option.prompt) onPick(option.prompt); }}
        >
          {option.label}
        </Button>
      ))}
    </div>
  );
}
