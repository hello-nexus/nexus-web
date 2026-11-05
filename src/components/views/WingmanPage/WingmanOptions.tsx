import { useTranslation } from '../../../lib/i18n';
import type { WingmanOption } from '../../../api/wingman';
import { Button } from '../../common/Button/Button';
import styles from './WingmanOptions.module.scss';

interface WingmanOptionsProps {
  options: readonly WingmanOption[];
  disabled?: boolean;
  /** Receives the tapped option's prompt, to send as the next ask. */
  onPick: (prompt: string) => void;
}

/** Big stacked choices under the latest answer. */
export function WingmanOptions({ options, disabled, onPick }: WingmanOptionsProps) {
  const { t } = useTranslation();
  if (options.length === 0) return null;
  return (
    <div className={styles.options} role="group" aria-label={t('wingman.options')}>
      {options.slice(0, 4).map((option, i) => (
        <Button key={`${i}-${option.label}`} size="lg" tone="accent" block disabled={disabled} onClick={() => onPick(option.prompt)}>
          {option.label}
        </Button>
      ))}
    </div>
  );
}
